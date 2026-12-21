import { createWorkflow, workflowEvent } from "@llamaindex/workflow";
import { Injectable, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

const startEvent = workflowEvent<{ documentId: string }>();
const completeEvent = workflowEvent<{ documentId: string }>();

@Injectable()
class WorkflowCompatibilityService {
  async run(): Promise<string> {
    const workflow = createWorkflow();
    workflow.handle([startEvent], (_context, event) => {
      return completeEvent.with({ documentId: event.data.documentId });
    });

    const context = workflow.createContext();
    const completion = context.stream.filter(completeEvent).take(1).toArray();
    context.sendEvent(startEvent.with({ documentId: "compatibility-check" }));
    const [result] = await completion;
    return result.data.documentId;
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
