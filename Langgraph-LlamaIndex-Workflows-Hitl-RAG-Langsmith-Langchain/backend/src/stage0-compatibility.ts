import { Annotation, Command, END, interrupt, MemorySaver, START, StateGraph } from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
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

  const llm = new ChatOpenAI({
    model: "deepseek-flash",
    apiKey: "stage-0-placeholder",
    configuration: { baseURL: "https://api.deepseek.com" },
    maxRetries: 0,
  });
  llm.withStructuredOutput(z.object({ finding: z.string() }));

  const embeddings = new OpenAIEmbeddings({
    model: "text-embedding-v4",
    apiKey: "stage-0-placeholder",
    configuration: { baseURL: "https://example.cn-beijing.maas.aliyuncs.com/compatible-mode/v1" },
    dimensions: 1024,
    maxRetries: 0,
  });
  if (!embeddings) {
    throw new Error("Bailian embedding client construction failed");
  }

  const instrumentedStep = traceable(async () => "ok", { name: "ingestion-step-check" });
  if (!instrumentedStep) {
    throw new Error("LangSmith tracing wrapper construction failed");
  }
}
