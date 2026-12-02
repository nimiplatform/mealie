from fastapi import APIRouter

from mealie.routes._base import controller
from mealie.routes._base.base_controllers import BaseUserController
from mealie.routes._base.permissions import Perm, require
from mealie.schema.group.ai_providers import (
    AIPromptOverrideUpdate,
    AIPromptsOut,
    AIProviderSettingsOut,
    AIProviderSettingsUpdate,
)
from mealie.services.openai import OpenAIService

settings_router = APIRouter(prefix="/groups/ai-providers/settings", tags=["Groups: AI Provider Settings"])
prompts_router = APIRouter(prefix="/groups/ai-providers/prompts", tags=["Groups: AI Prompts"])


@controller(settings_router)
class GroupAIProviderSettingsController(BaseUserController):
    @settings_router.get("", response_model=AIProviderSettingsOut, dependencies=[require(Perm.GROUP_MANAGE)])
    def get_ai_provider_settings(self) -> AIProviderSettingsOut:
        return self.repos.group_ai_provider_settings.get_one(self.group_id)

    @settings_router.put("", response_model=AIProviderSettingsOut, dependencies=[require(Perm.GROUP_MANAGE)])
    def update_ai_provider_settings(self, settings: AIProviderSettingsUpdate) -> AIProviderSettingsOut:
        return self.repos.group_ai_provider_settings.update(self.group_id, settings)


@controller(prompts_router)
class GroupAIPromptController(BaseUserController):
    @property
    def service(self) -> OpenAIService:
        return OpenAIService(self.repos)

    @prompts_router.get("", response_model=AIPromptsOut, dependencies=[require(Perm.GROUP_MANAGE)])
    def get_ai_prompts(self) -> AIPromptsOut:
        return self.service.get_prompts()

    @prompts_router.put("/{prompt_name}", response_model=AIPromptsOut, dependencies=[require(Perm.GROUP_MANAGE)])
    def update_ai_prompt(self, prompt_name: str, data: AIPromptOverrideUpdate) -> AIPromptsOut:
        return self.service.save_prompt_override(prompt_name, data)

    @prompts_router.delete("/{prompt_name}", response_model=AIPromptsOut, dependencies=[require(Perm.GROUP_MANAGE)])
    def delete_ai_prompt(self, prompt_name: str) -> AIPromptsOut:
        return self.service.delete_prompt_override(prompt_name)
