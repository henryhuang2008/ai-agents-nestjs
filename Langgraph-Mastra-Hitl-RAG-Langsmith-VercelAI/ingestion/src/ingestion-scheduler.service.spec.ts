import { ConfigService } from "@nestjs/config";
import { SCHEDULED_INGESTION_JOB_NAME } from "@copilot/shared";
import { Queue } from "bullmq";
import { jest } from "@jest/globals";
import { IngestionScheduler } from "./ingestion-scheduler.service";

describe("IngestionScheduler", () => {
  const upsertJobScheduler = jest.fn().mockResolvedValue(undefined);
  const queue = { upsertJobScheduler } as unknown as Queue;

  beforeEach(() => upsertJobScheduler.mockClear());

  it("registers bounded daily syncs when enabled", async () => {
    const config = { get: () => "true" } as unknown as ConfigService;
    await new IngestionScheduler(config, queue).onApplicationBootstrap();
    expect(upsertJobScheduler).toHaveBeenCalledTimes(2);
    expect(upsertJobScheduler).toHaveBeenCalledWith(
      "nvd-daily",
      { pattern: "0 2 * * *" },
      expect.objectContaining({
        name: SCHEDULED_INGESTION_JOB_NAME,
        data: { source: "nvd", limit: 20 },
        opts: { attempts: 3, backoff: { type: "exponential", delay: 2_000 } },
      }),
    );
    expect(upsertJobScheduler).toHaveBeenCalledWith(
      "cisa-daily",
      { pattern: "0 3 * * *" },
      expect.objectContaining({ data: { source: "cisa-kev", limit: 20 } }),
    );
  });

  it("does not register syncs when disabled", async () => {
    const config = { get: () => "false" } as unknown as ConfigService;
    await new IngestionScheduler(config, queue).onApplicationBootstrap();
    expect(upsertJobScheduler).not.toHaveBeenCalled();
  });
});
