import { BaseAPI } from "../base/base-clients";
import type { AIPromptOverrideUpdate, AIPromptsOut } from "~/lib/api/types/group";

const prompts = (groupId: string) => `/api/admin/groups/${groupId}/ai-providers/prompts`;

export class AdminAIProvidersApi extends BaseAPI {
  async getPrompts(groupId: string) {
    return await this.requests.get<AIPromptsOut>(prompts(groupId));
  }

  async updatePrompt(groupId: string, name: string, payload: AIPromptOverrideUpdate) {
    return await this.requests.put<AIPromptsOut, AIPromptOverrideUpdate>(`${prompts(groupId)}/${name}`, payload);
  }

  async deletePrompt(groupId: string, name: string) {
    return await this.requests.delete<AIPromptsOut>(`${prompts(groupId)}/${name}`);
  }
}
