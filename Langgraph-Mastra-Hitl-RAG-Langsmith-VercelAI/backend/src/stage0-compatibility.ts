import { Annotation, Command, END, interrupt, MemorySaver, START, StateGraph } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { Output } from "ai";
import { z } from "zod";
import { traceable } from "langsmith/traceable";

const investigationState = Annotation.Root({
  evidence: Annotation<string[]>({
    reducer: (current, update) => current.concat(update),
    default: () => [],
  }),
  decision: Annotation<string>(),
});

export async function verifyAgentApis(): Promise<void> {
  const graph = new StateGraph(investigationState)
    .addNode("publicEvidence", () => ({ evidence: ["public"] }))
    .addNode("internalEvidence", () => ({ evidence: ["internal"] }))
    .addNode("review", () => ({ decision: interrupt("Review evidence") as string }))
    .addEdge(START, "publicEvidence")
    .addEdge(START, "internalEvidence")
    .addEdge("publicEvidence", "review")
    .addEdge("internalEvidence", "review")
    .addEdge("review", END)
    .compile({ checkpointer: new MemorySaver() });

  const config = { configurable: { thread_id: "stage-0-check" } };
  await graph.invoke({ evidence: [] }, config);
  const result = await graph.invoke(new Command({ resume: "approved" }), config);
  if (result.decision !== "approved" || result.evidence.length !== 2) {
    throw new Error("LangGraph compatibility check failed");
  }

  const postgresSaver = PostgresSaver.fromConnString("postgresql://localhost/compatibility");
  if (!postgresSaver) {
    throw new Error("PostgreSQL checkpointer construction failed");
  }

  const deepseek = createOpenAICompatible({
    name: "deepseek",
    apiKey: "stage-0-placeholder",
    baseURL: "https://api.deepseek.com",
  });
  if (!deepseek.languageModel("deepseek-flash") || !Output.object({ schema: z.object({ finding: z.string() }) })) {
    throw new Error("DeepSeek AI SDK construction failed");
  }

  const bailian = createOpenAICompatible({
    name: "bailian",
    apiKey: "stage-0-placeholder",
    baseURL: "https://example.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
  });
  if (!bailian.embeddingModel("text-embedding-v4")) {
    throw new Error("Bailian embedding client construction failed");
  }

  const instrumentedStep = traceable(async () => "ok", { name: "ingestion-step-check" });
  if (!instrumentedStep) {
    throw new Error("LangSmith tracing wrapper construction failed");
  }
}
