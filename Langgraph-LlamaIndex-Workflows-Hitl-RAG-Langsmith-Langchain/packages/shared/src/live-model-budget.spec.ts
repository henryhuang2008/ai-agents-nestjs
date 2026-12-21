import { randomUUID } from "node:crypto";
import { createPrismaClient } from "./database";
import { reserveLiveDeepSeekRequest } from "./live-model-budget";

const databaseUrl = process.env.TEST_DATABASE_URL;
const databaseSuite = databaseUrl ? describe : describe.skip;

databaseSuite("live DeepSeek request budget", () => {
  const key = `budget-test-${randomUUID()}`;

  it("persists reservations across client instances and stops at the limit", async () => {
    const first = createPrismaClient(databaseUrl!);
    const second = createPrismaClient(databaseUrl!);
    try {
      expect(await reserveLiveDeepSeekRequest(first, key, 2)).toBe(1);
      expect(await reserveLiveDeepSeekRequest(second, key, 2)).toBe(2);
      await expect(reserveLiveDeepSeekRequest(first, key, 2))
        .rejects.toThrow("limit reached");
    } finally {
      await first.liveModelBudget.deleteMany({ where: { key } });
      await Promise.all([first.$disconnect(), second.$disconnect()]);
    }
  });
});
