import { PrismaClient } from "@prisma/client";
import { reserveLiveDeepSeekRequest } from "@copilot/shared";
import { DeepSeekAdapter } from "./deepseek.adapter";
import { type RemediationDraft } from "./remediation-draft.schema";

export class LiveDeepSeekTestRunner {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly model: DeepSeekAdapter,
    private readonly budgetKey = "deepseek-live-tests",
    private readonly limit = 10,
  ) {}

  async run(prompt: string): Promise<RemediationDraft> {
    await reserveLiveDeepSeekRequest(this.prisma, this.budgetKey, this.limit);
    return this.model.generateDraft(prompt);
  }
}
