import { BaseAPI } from "../base/base-clients";
import type { AIPromptOverrideUpdate, AIPromptsOut } from "~/lib/api/types/group";

const prompts = "/api/groups/ai-providers/prompts";

export class AIProvidersAPI extends BaseAPI {
  async getPrompts() {
    return await this.requests.get<AIPromptsOut>(prompts);
  }

  async updatePrompt(name: string, payload: AIPromptOverrideUpdate) {
    return await this.requests.put<AIPromptsOut, AIPromptOverrideUpdate>(`${prompts}/${name}`, payload);
  }

  async deletePrompt(name: string) {
    return await this.requests.delete<AIPromptsOut>(`${prompts}/${name}`);
  }
}
