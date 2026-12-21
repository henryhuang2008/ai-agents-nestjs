import { ConfigService } from "@nestjs/config";
import { jest } from "@jest/globals";
import { PrismaService } from "../database/prisma.service";
import { BackendTelemetryService } from "../observability/backend-telemetry.service";
import { DeepSeekAdapter } from "./deepseek.adapter";
import { DeepSeekService } from "./deepseek.service";

const draft = {
  cveId: "CVE-2021-44228", summary: "Scripted", priority: "HIGH" as const,
  affectedAssetIds: [], actions: ["Upgrade"], citations: [],
};

it("reserves the shared live-test budget before an API graph draft", async () => {
  const order: string[] = [];
  const adapter = jest.spyOn(DeepSeekAdapter.prototype, "generateDraft")
    .mockImplementation(async () => { order.push("model"); return draft; });
  const prisma = { $queryRaw: async () => { order.push("reserve"); return [{ used: 1 }]; } } as unknown as PrismaService;
  const config = { get: (name: string) => ({
    DEEPSEEK_API_KEY: "scripted", LIVE_DEEPSEEK_TEST: "1",
  })[name as "DEEPSEEK_API_KEY" | "LIVE_DEEPSEEK_TEST"] } as ConfigService;
  const telemetry = { run: async (_name: string, _metadata: unknown, operation: () => Promise<unknown>) => operation() } as unknown as BackendTelemetryService;
  try {
    await expect(new DeepSeekService(config, telemetry, prisma).generateDraft("prompt")).resolves.toEqual(draft);
    expect(order).toEqual(["reserve", "model"]);
  } finally {
    adapter.mockRestore();
  }
});

it("blocks dispatch when the shared live-test budget is exhausted", async () => {
  const adapter = jest.spyOn(DeepSeekAdapter.prototype, "generateDraft").mockResolvedValue(draft);
  const prisma = { $queryRaw: async () => [] } as unknown as PrismaService;
  const config = { get: (name: string) => ({
    DEEPSEEK_API_KEY: "scripted", LIVE_DEEPSEEK_TEST: "1",
  })[name as "DEEPSEEK_API_KEY" | "LIVE_DEEPSEEK_TEST"] } as ConfigService;
  const telemetry = { run: async (_name: string, _metadata: unknown, operation: () => Promise<unknown>) => operation() } as unknown as BackendTelemetryService;
  try {
    await expect(new DeepSeekService(config, telemetry, prisma).generateDraft("prompt"))
      .rejects.toThrow("limit reached");
    expect(adapter).not.toHaveBeenCalled();
  } finally {
    adapter.mockRestore();
  }
});
