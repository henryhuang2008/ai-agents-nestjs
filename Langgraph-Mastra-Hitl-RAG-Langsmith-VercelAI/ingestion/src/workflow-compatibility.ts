import { createStep, createWorkflow } from "@mastra/core/workflows";
import { Injectable, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { z } from "zod";

@Injectable()
class WorkflowCompatibilityService {
  async run(): Promise<string> {
    const schema = z.object({ documentId: z.string() });
    const step = createStep({
      id: "check", inputSchema: schema, outputSchema: schema,
      execute: async ({ inputData }) => inputData,
    });
    const workflow = createWorkflow({
      id: "compatibility-check", inputSchema: schema, outputSchema: schema,
    }).then(step).commit();
    const run = await workflow.createRun();
    const result = await run.start({ inputData: { documentId: "compatibility-check" } });
    if (result.status !== "success") throw new Error(`Mastra workflow ${result.status}`);
    return result.result.documentId;
  }
}

@Module({ providers: [WorkflowCompatibilityService] })
class WorkflowCompatibilityModule {}

export async function verifyWorkflowApi(): Promise<string> {
  const app = await NestFactory.createApplicationContext(WorkflowCompatibilityModule, {
    logger: false,
  });
  try {
    return await app.get(WorkflowCompatibilityService).run();
  } finally {
    await app.close();
  }
}
