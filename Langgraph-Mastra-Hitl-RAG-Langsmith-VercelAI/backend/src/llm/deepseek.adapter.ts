import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText, Output } from "ai";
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
    if (client) {
      this.client = client;
    } else {
      const provider = createOpenAICompatible({
        name: "deepseek",
        apiKey: options.apiKey,
        baseURL: options.baseUrl,
      });
      this.client = {
        invoke: async (prompt) => (await generateText({
          model: provider.languageModel(options.model),
          prompt,
          output: Output.object({ schema: remediationDraftSchema }),
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
        })).output,
      };
    }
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
