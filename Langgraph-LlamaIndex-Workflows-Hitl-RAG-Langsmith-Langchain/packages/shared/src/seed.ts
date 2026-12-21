import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { hash } from "bcryptjs";
import { Criticality, Environment, Role } from "@prisma/client";
import { createPrismaClient } from "./database";

interface SeedAsset {
  name: string;
  environment: Environment;
  criticality: Criticality;
  owner: string;
  software: Array<{ name: string; version?: string; ecosystem?: string }>;
}

async function seed(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL ??
    "postgresql://copilot:copilot@localhost:5432/copilot";
  const password = process.env.SEED_PASSWORD || randomBytes(24).toString("base64url");
  const passwordHash = await hash(password, 12);
  const prisma = createPrismaClient(databaseUrl);
  const assetsPath = resolve(__dirname, "../../../sample-data/assets.json");
  const assets = JSON.parse(await readFile(assetsPath, "utf8")) as SeedAsset[];

  try {
    await prisma.$transaction(async (transaction) => {
      for (const [email, role] of [
        ["analyst@example.local", Role.ANALYST],
        ["reviewer@example.local", Role.REVIEWER],
        ["admin@example.local", Role.ADMIN],
      ] as const) {
        await transaction.user.upsert({
          where: { email },
          create: { email, role, passwordHash },
          update: { role, passwordHash },
        });
      }

      for (const asset of assets) {
        await transaction.asset.upsert({
          where: { name: asset.name },
          create: {
            name: asset.name,
            environment: asset.environment,
            criticality: asset.criticality,
            owner: asset.owner,
            software: { create: asset.software },
          },
          update: {
            environment: asset.environment,
            criticality: asset.criticality,
            owner: asset.owner,
            software: { deleteMany: {}, create: asset.software },
          },
        });
      }
    });
    console.log("Seeded analyst, reviewer, admin, and synthetic assets.");
    if (!process.env.SEED_PASSWORD) {
      console.log(`Temporary local account password: ${password}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

void seed().catch((error: unknown) => {
  console.error("Seed failed", error);
  process.exitCode = 1;
});
