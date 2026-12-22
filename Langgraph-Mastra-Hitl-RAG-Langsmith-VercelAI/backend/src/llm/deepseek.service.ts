import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DeepSeekAdapter } from "./deepseek.adapter";
import { type RemediationDraft } from "./remediation-draft.schema";
import { BackendTelemetryService } from "../observability/backend-telemetry.service";
import { reserveLiveDeepSeekRequest } from "@copilot/shared";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class DeepSeekService {
  constructor(
    private readonly config: ConfigService,
    private readonly telemetry: BackendTelemetryService,
    private readonly prisma: PrismaService,
  ) {}

  async generateDraft(prompt: string): Promise<RemediationDraft> {
    const apiKey = this.config.get<string>("DEEPSEEK_API_KEY");
    if (!apiKey) {
      throw new Error("DEEPSEEK_API_KEY is required for model requests");
    }
    const adapter = new DeepSeekAdapter({
      apiKey,
      baseUrl: this.config.get<string>("DEEPSEEK_BASE_URL") ?? "https://api.deepseek.com",
      model: this.config.get<string>("DEEPSEEK_MODEL") ?? "deepseek-flash",
    });
    if (this.config.get<string>("LIVE_DEEPSEEK_TEST") === "1") {
      await reserveLiveDeepSeekRequest(this.prisma);
    }
    return this.telemetry.run("provider.deepseek.draft", {
      provider: "deepseek", model: this.config.get<string>("DEEPSEEK_MODEL") ?? "deepseek-flash",
      requestCount: 1,
    }, () => adapter.generateDraft(prompt));
  }
}
