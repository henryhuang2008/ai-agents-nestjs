import { createPrismaClient } from "@copilot/shared";
import { DeepSeekAdapter } from "./deepseek.adapter";
import { LiveDeepSeekTestRunner } from "./live-test-runner";

async function main(): Promise<void> {
  if (process.env.LIVE_DEEPSEEK_TEST !== "1") {
    throw new Error("Set LIVE_DEEPSEEK_TEST=1 to enable a live model request");
  }
  const apiKey = process.env.DEEPSEEK_API_KEY;
  const databaseUrl = process.env.DATABASE_URL;
  if (!apiKey || !databaseUrl) {
    throw new Error("DEEPSEEK_API_KEY and DATABASE_URL are required");
  }

  const prisma = createPrismaClient(databaseUrl);
  try {
    const model = new DeepSeekAdapter({
      apiKey,
      baseUrl: process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com",
      model: process.env.DEEPSEEK_MODEL ?? "deepseek-flash",
    });
    const runner = new LiveDeepSeekTestRunner(prisma, model);
    const draft = await runner.run(
      "Create a concise example remediation draft for CVE-2021-44228. " +
      "Use an empty affectedAssetIds and citations list because no evidence is provided.",
    );
    console.log(JSON.stringify(draft));
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error("Live DeepSeek smoke test failed", error);
  process.exitCode = 1;
});
