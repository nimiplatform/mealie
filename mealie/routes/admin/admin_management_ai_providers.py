from fastapi import APIRouter
from pydantic import UUID4

from mealie.repos.repository_factory import AllRepositories
from mealie.routes._base import BaseAdminController, controller
from mealie.schema.group.ai_providers import AIPromptOverrideUpdate, AIPromptsOut
from mealie.services.openai import OpenAIService

router = APIRouter(prefix="/groups/{group_id}/ai-providers")


@controller(router)
class AdminGroupAIProviderController(BaseAdminController):
    def _group_repos(self, group_id: UUID4) -> AllRepositories:
        return AllRepositories(self.session, group_id=group_id, household_id=None)

    @router.get("/prompts", response_model=AIPromptsOut, tags=["Admin: AI Prompts"])
    def get_ai_prompts(self, group_id: UUID4):
        return OpenAIService(self._group_repos(group_id)).get_prompts()

    @router.put("/prompts/{prompt_name}", response_model=AIPromptsOut, tags=["Admin: AI Prompts"])
    def update_ai_prompt(self, group_id: UUID4, prompt_name: str, data: AIPromptOverrideUpdate):
        return OpenAIService(self._group_repos(group_id)).save_prompt_override(prompt_name, data)

    @router.delete("/prompts/{prompt_name}", response_model=AIPromptsOut, tags=["Admin: AI Prompts"])
    def delete_ai_prompt(self, group_id: UUID4, prompt_name: str):
        return OpenAIService(self._group_repos(group_id)).delete_prompt_override(prompt_name)
