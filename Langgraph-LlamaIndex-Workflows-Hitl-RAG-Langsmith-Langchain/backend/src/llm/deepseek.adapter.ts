import { ChatOpenAI } from "@langchain/openai";
import { remediationDraftSchema, type RemediationDraft } from "./remediation-draft.schema";

export interface DeepSeekOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs?: number;
}

export interface StructuredModel {
  invoke(prompt: string): Promise<unknown>;
}

export class DeepSeekAdapter {
  private readonly client: StructuredModel;

  constructor(options: DeepSeekOptions, client?: StructuredModel) {
    this.client = client ?? new ChatOpenAI({
      apiKey: options.apiKey,
      model: options.model,
      configuration: { baseURL: options.baseUrl },
      maxRetries: 0,
      timeout: options.timeoutMs ?? 30_000,
    }).withStructuredOutput(remediationDraftSchema);
  }

  async generateDraft(prompt: string): Promise<RemediationDraft> {
    if (!prompt.trim()) {
      throw new Error("DeepSeek prompt must contain text");
    }
    let result: unknown;
    try {
      result = await this.client.invoke(prompt);
    } catch {
      throw new Error("DeepSeek request failed");
    }
    return remediationDraftSchema.parse(result);
  }
}
