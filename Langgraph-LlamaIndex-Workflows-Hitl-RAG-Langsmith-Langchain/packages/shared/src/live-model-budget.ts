import { PrismaClient } from "@prisma/client";

export async function reserveLiveDeepSeekRequest(
  prisma: PrismaClient,
  key = "deepseek-live-tests",
  limit = 10,
): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ used: number }>>`
    INSERT INTO "LiveModelBudget" ("key", "used", "updatedAt")
    VALUES (${key}, 1, NOW())
    ON CONFLICT ("key") DO UPDATE
      SET "used" = "LiveModelBudget"."used" + 1,
          "updatedAt" = NOW()
      WHERE "LiveModelBudget"."used" < ${limit}
    RETURNING "used"
  `;
  if (rows.length === 0 || rows[0].used > limit) {
    throw new Error("DeepSeek live testing limit reached");
  }
  return rows[0].used;
}
