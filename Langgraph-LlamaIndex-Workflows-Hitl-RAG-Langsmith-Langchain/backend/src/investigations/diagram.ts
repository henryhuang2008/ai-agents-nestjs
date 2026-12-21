import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../app.module";
import { InvestigationGraphService } from "./investigation-graph.service";

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    process.stdout.write(app.get(InvestigationGraphService).diagram());
  } finally {
    await app.close();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not draw graph");
  process.exitCode = 1;
});
