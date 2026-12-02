"""The cooking workflow keeps its schemas; inference must use the parent business pipe."""

from unittest.mock import AsyncMock, MagicMock

import pytest
from pydantic import ValidationError

from mealie.schema.openai._base import OpenAIBase
from mealie.schema.openai.recipe import OpenAIRecipe
from mealie.services.openai import OpenAIService
from mealie.services.openai import openai as service


class RecipeNote(OpenAIBase):
    text: str


@pytest.mark.asyncio
async def test_structure_preserves_schema_source_and_unicode(monkeypatch):
    call = AsyncMock(return_value='{"text":"一杯水"}')
    monkeypatch.setattr(service, "recipe_ai", call)
    result = await OpenAIService(MagicMock()).get_response("extract", "一杯水", response_schema=RecipeNote)
    assert result.text == "一杯水"
    call.assert_awaited_once_with(
        "recipe.structure",
        {
            "instructions": "extract",
            "source": "一杯水",
            "schema": {**RecipeNote.model_json_schema(), "additionalProperties": False},
            "name": "RecipeNote",
            "images": [],
        },
    )


def test_generation_cannot_omit_ingredients_or_steps():
    schema = service.recipe_output_schema(OpenAIRecipe)
    assert {"ingredients", "instructions"} <= set(schema["required"])
    assert schema["$defs"]["OpenAIRecipeInstruction"]["additionalProperties"] is False
    assert "title" in schema["$defs"]["OpenAIRecipeIngredient"]["required"]


@pytest.mark.asyncio
@pytest.mark.parametrize("response", ['{"wrong":"document"}', "not JSON", ""])
async def test_invalid_recipe_result_is_not_a_saved_recipe(monkeypatch, response):
    monkeypatch.setattr(service, "recipe_ai", AsyncMock(return_value=response))
    with pytest.raises(ValidationError):
        await OpenAIService(MagicMock()).get_response("extract", "source", response_schema=RecipeNote)


@pytest.mark.asyncio
async def test_standalone_process_never_attempts_private_inference(tmp_path):
    audio = tmp_path / "source.mp3"
    audio.write_bytes(b"ID3")
    with pytest.raises(RuntimeError, match="Nimi Home"):
        await OpenAIService(MagicMock()).transcribe_audio(audio)
