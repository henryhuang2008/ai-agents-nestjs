import { randomUUID } from "node:crypto";
import { createPrismaClient } from "@copilot/shared";
import { DeepSeekAdapter } from "./deepseek.adapter";
import { LiveDeepSeekTestRunner } from "./live-test-runner";

const databaseUrl = process.env.TEST_DATABASE_URL;
const databaseSuite = databaseUrl ? describe : describe.skip;

databaseSuite("live DeepSeek test runner", () => {
  const key = `fake-transport-${randomUUID()}`;
  const prisma = createPrismaClient(databaseUrl!);
  let calls = 0;
  const model = new DeepSeekAdapter({
    apiKey: "unused",
    baseUrl: "https://example.com",
    model: "deepseek-flash",
  }, {
    async invoke() {
      calls += 1;
      return {
        cveId: "CVE-2021-44228",
        summary: "Fixture",
        priority: "HIGH",
        affectedAssetIds: [],
        actions: ["Upgrade"],
        citations: [],
      };
    },
  });

  afterAll(async () => {
    await prisma.liveModelBudget.deleteMany({ where: { key } });
    await prisma.$disconnect();
  });

  it("reserves before dispatch and blocks the third fake request", async () => {
    const runner = new LiveDeepSeekTestRunner(prisma, model, key, 2);
    await runner.run("first");
    await runner.run("second");
    await expect(runner.run("third")).rejects.toThrow("limit reached");
    expect(calls).toBe(2);
  });
});
