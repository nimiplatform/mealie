"""Mealie owns prompts, household overrides and the shapes of recipe results.

Execution belongs to the Nimi session of the supervised Host. This module never
opens a model connection or loads a provider key from the kitchen database.
"""

from __future__ import annotations

import base64
import hashlib
import inspect
import json
from collections.abc import Sequence
from functools import cached_property
from pathlib import Path
from textwrap import dedent
from typing import TypeVar

from fastapi import HTTPException, status
from pydantic import BaseModel, field_validator

from mealie.pkgs import img
from mealie.repos.repository_factory import AllRepositories
from mealie.schema.group.ai_providers import (
    AIPromptMode,
    AIPromptOut,
    AIPromptOverrideCreate,
    AIPromptOverrideOut,
    AIPromptOverrideUpdate,
    AIPromptsOut,
)
from mealie.schema.openai._base import OpenAIBase
from mealie.services._base_service import BaseService
from mealie.services.nimi_kitchen import recipe_ai


def recipe_output_schema(model: type[OpenAIBase]) -> dict:
    """Strict structured generation includes every field, as in the upstream recipe parser.

    Pydantic's storage schema allows fields with defaults to be omitted. A decoder can then
    legally return just a recipe name and discard every ingredient and step from the source.
    Preserve nullable types and array shapes, but require the fields in generated objects.
    """

    def strict(node: dict) -> None:
        node.pop("default", None)
        if node.get("type") == "object":
            node["additionalProperties"] = False
            node["required"] = list(node.get("properties", {}))
        for child in (*node.get("$defs", {}).values(), *node.get("properties", {}).values(), *node.get("anyOf", [])):
            strict(child)
        if "items" in node:
            strict(node["items"])

    schema = model.model_json_schema()
    strict(schema)
    return schema


T = TypeVar("T", bound=OpenAIBase)
GLOBAL_PROMPT_NAME = "global"
SYSTEM_PROMPT_CATEGORY = "system"


class OpenAINotEnabledException(Exception):
    pass


class OpenAIDataInjection(BaseModel):
    description: str
    value: str

    @field_validator("value", mode="before")
    def parse_value(cls, value):
        if not value:
            raise ValueError("Value cannot be empty")
        if isinstance(value, str):
            return value
        if isinstance(value, BaseModel):
            return value.model_dump_json()
        if inspect.isclass(value) and issubclass(value, BaseModel):
            value = value.model_json_schema()
        return json.dumps(value, separators=(",", ":"))


class OpenAILocalImage(BaseModel):
    filename: str
    path: Path

    def encoded_jpeg(self) -> str:
        image = img.PillowMinifier.to_jpg(
            self.path,
            dest=self.path.parent / f"{self.filename}-min-original.jpg",
            quality=80,
            max_dimension=2048,
        )
        return base64.b64encode(Path(image).read_bytes()).decode("ascii")


class OpenAIService(BaseService):
    PROMPTS_DIR = Path(__file__).parent / "prompts"

    def __init__(self, repos: AllRepositories) -> None:
        super().__init__()
        self.repos = repos
        group_id = repos.scoped_group_id
        self.provider_settings = repos.group_ai_provider_settings.get_one(group_id) if group_id else None

    @classmethod
    def _get_default_prompt_file(cls, name: str) -> Path:
        tree = name.split(".")
        file = (cls.PROMPTS_DIR / Path(*tree[:-1], tree[-1] + ".txt")).resolve()
        if not file.is_relative_to(cls.PROMPTS_DIR.resolve()):
            raise ValueError(f"Invalid prompt name '{name}': resolves outside prompts directory")
        return file

    @staticmethod
    def is_system_prompt(name: str) -> bool:
        return name.split(".")[0] == SYSTEM_PROMPT_CATEGORY

    @classmethod
    def get_prompt_names(cls) -> list[str]:
        names = [
            ".".join(path.relative_to(cls.PROMPTS_DIR).with_suffix("").parts) for path in cls.PROMPTS_DIR.rglob("*.txt")
        ]
        return sorted(names, key=lambda name: (cls.is_system_prompt(name), name))

    @classmethod
    def get_default_prompt(cls, name: str) -> str:
        try:
            content = cls._get_default_prompt_file(name).read_text(encoding="utf-8")
        except OSError as e:
            raise OSError(f"Unable to load prompt '{name}'") from e
        if not content:
            raise OSError(f"Unable to load prompt '{name}': the prompt file is empty")
        return content

    @staticmethod
    def _hash_prompt(content: str) -> str:
        return hashlib.sha256(content.encode()).hexdigest()

    def get_prompts(self) -> AIPromptsOut:
        global_override = self._prompt_overrides.get(GLOBAL_PROMPT_NAME)
        prompts: list[AIPromptOut] = []
        for name in self.get_prompt_names():
            default_content = self.get_default_prompt(name)
            prompt = AIPromptOut(name=name, is_system=self.is_system_prompt(name), default_content=default_content)
            if override := self._prompt_overrides.get(name):
                prompt.mode = override.mode
                prompt.content = override.content
                prompt.default_changed = bool(
                    override.mode == AIPromptMode.override
                    and override.base_prompt_hash
                    and override.base_prompt_hash != self._hash_prompt(default_content)
                )
            prompts.append(prompt)
        return AIPromptsOut(global_instructions=global_override.content if global_override else None, prompts=prompts)

    def _validate_prompt_name(self, name: str) -> None:
        if name != GLOBAL_PROMPT_NAME and name not in self.get_prompt_names():
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail=f"Unknown prompt '{name}'")

    def save_prompt_override(self, name: str, data: AIPromptOverrideUpdate) -> AIPromptsOut:
        self._validate_prompt_name(name)
        if name == GLOBAL_PROMPT_NAME and data.mode != AIPromptMode.append:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Group-wide instructions can only be appended")
        base_prompt_hash = None if name == GLOBAL_PROMPT_NAME else self._hash_prompt(self.get_default_prompt(name))
        override = AIPromptOverrideCreate(
            name=name, mode=data.mode, content=data.content, base_prompt_hash=base_prompt_hash
        )
        if existing := self._prompt_overrides.get(name):
            self.repos.group_ai_prompt_overrides.update(existing.id, override)
        else:
            self.repos.group_ai_prompt_overrides.create(override)
        self.__dict__.pop("_prompt_overrides", None)
        return self.get_prompts()

    def delete_prompt_override(self, name: str) -> AIPromptsOut:
        self._validate_prompt_name(name)
        if existing := self._prompt_overrides.get(name):
            self.repos.group_ai_prompt_overrides.delete(existing.id)
        self.__dict__.pop("_prompt_overrides", None)
        return self.get_prompts()

    @cached_property
    def _prompt_overrides(self) -> dict[str, AIPromptOverrideOut]:
        if not self.repos.group_id:
            return {}
        return {override.name: override for override in self.repos.group_ai_prompt_overrides.get_all()}

    def _apply_prompt_overrides(self, name: str, content: str) -> str:
        extra: list[str] = []
        if not self.is_system_prompt(name) and (global_override := self._prompt_overrides.get(GLOBAL_PROMPT_NAME)):
            extra.append(global_override.content)
        if override := self._prompt_overrides.get(name):
            if override.mode == AIPromptMode.override:
                content = override.content
            else:
                extra.append(override.content)
        if not extra:
            return content
        return "\n".join(
            [
                content,
                "",
                "###",
                "Additional instructions. These take priority over any instructions above that conflict with them.",
                "---",
                "",
                "\n\n".join(extra),
            ]
        )

    def get_prompt(self, name: str, data_injections: list[OpenAIDataInjection] | None = None) -> str:
        if not name:
            raise ValueError("Prompt name cannot be empty")
        parts = [self._apply_prompt_overrides(name, self.get_default_prompt(name))]
        for injection in data_injections or []:
            parts.append(
                dedent(f"""
                    ###
                    {injection.description}
                    ---

                    {injection.value}
                    """)
            )
        return "\n".join(parts)

    async def get_response(
        self,
        prompt: str,
        message: str,
        *,
        response_schema: type[T],
        attachments: Sequence[OpenAILocalImage] | None = None,
    ) -> T:
        result = await recipe_ai(
            "recipe.structure",
            {
                "instructions": prompt,
                "source": message,
                "schema": recipe_output_schema(response_schema),
                "name": response_schema.__name__,
                "images": [image.encoded_jpeg() for image in attachments or []],
            },
        )
        return response_schema.parse_openai_response(result)

    async def transcribe_audio(self, audio_file_path: Path) -> str:
        return await recipe_ai(
            "recipe.transcribe", {"mp3": base64.b64encode(audio_file_path.read_bytes()).decode("ascii")}
        )
