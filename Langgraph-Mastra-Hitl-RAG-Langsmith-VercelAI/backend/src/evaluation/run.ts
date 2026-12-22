import { randomUUID } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { Criticality, Environment, Role } from "@prisma/client";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { Client } from "langsmith/client";
import { createPrismaClient, type KnowledgeCandidate } from "@copilot/shared";
import { PrismaService } from "../database/prisma.service";
import { GraphCheckpointService } from "../investigations/graph-checkpoint.service";
import { InvestigationGraphService } from "../investigations/investigation-graph.service";
import { InventoryToolService, KnowledgeToolService } from "../investigations/investigation-tools.service";
import { type InventoryAsset } from "../investigations/investigation-policy";
import { PublicIntelService, type PublicEvidence } from "../investigations/public-intel";
import { DeepSeekService } from "../llm/deepseek.service";
import { BackendTelemetryService } from "../observability/backend-telemetry.service";
import { fuseCandidates, type KnowledgeEvidence } from "../knowledge/rrf";
import { retrievalChecks, workflowChecks, type EvaluationCheck } from "./evaluators";

interface RetrievalCase {
  id: string;
  query: string;
  expectedEvidenceIds: string[];
  vectorRankedIds: string[];
  keywordRankedIds: string[];
}

interface WorkflowCase {
  id: string;
  sourceStatus: "found" | "missing";
  knowledgeIds: string[];
  citationId: string;
  decisions: Array<"APPROVE" | "REVISE" | "REJECT">;
  expectedPriority: string;
  expectedStatus: string;
  expectedProposals: number;
  expectedTasks: number;
  expectedAudits: number;
  expectedModelCalls: number;
}

interface Dataset {
  version: string;
  cveId: string;
  inventoryFixture: string;
  retrieval: RetrievalCase[];
  workflows: WorkflowCase[];
}

interface CaseResult {
  id: string;
  checks: EvaluationCheck[];
}

function candidate(id: string, text: string): KnowledgeCandidate {
  return {
    id, documentId: id, versionId: `${id}:v1`, version: 1, externalId: id,
    source: "file", type: "markdown", title: id, sourceUrl: null, text,
    page: null, publishedAt: null, rankScore: 1,
  };
}

async function publish(version: string, results: CaseResult[], project: string, apiKey: string): Promise<void> {
  const client = new Client({ apiKey, hideMetadata: () => ({}), omitTracedRuntimeInfo: true });
  const datasetName = `${project}-evaluation-v${version}`;
  if (!await client.hasDataset({ datasetName })) {
    await client.createDataset(datasetName, {
      description: "Synthetic vulnerability copilot evaluation; no document or prompt content",
      metadata: { version },
    });
    await client.createExamples(results.map((result) => ({
      dataset_name: datasetName,
      inputs: { caseId: result.id },
      reference_outputs: { passed: true },
    })));
  }
  for (const result of results) {
    const runId = randomUUID();
    const passed = result.checks.every((check) => check.passed);
    await client.createRun({
      id: runId, name: result.id, run_type: "chain", project_name: `${project}-evaluation`,
      inputs: { caseId: result.id },
      outputs: { passed, checks: result.checks.map(({ name, passed: ok }) => ({ name, passed: ok })) },
      start_time: Date.now(), end_time: Date.now(),
    });
  }
  await client.awaitPendingTraceBatches();
}

async function main(): Promise<void> {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error("TEST_DATABASE_URL is required; evaluations use the migrated test database");
  const dataset = JSON.parse(await readFile(resolve("backend/evaluation/dataset.v1.json"), "utf8")) as Dataset;
  const inventoryRaw = JSON.parse(await readFile(resolve(dataset.inventoryFixture), "utf8")) as Array<{
    name: string; environment: Environment; criticality: Criticality;
    software: Array<{ name: string; version?: string; ecosystem?: string }>;
  }>;
  const inventory: InventoryAsset[] = inventoryRaw.map((asset) => ({
    id: asset.name, name: asset.name, environment: asset.environment,
    criticality: asset.criticality,
    software: asset.software.map((item) => ({
      name: item.name, version: item.version ?? null, ecosystem: item.ecosystem ?? null,
    })),
  }));
  const documents = new Map([
    ["doc:log4j-runbook", await readFile(resolve("sample-data/log4j-runbook.md"), "utf8")],
    ["doc:security-policy", await readFile(resolve("sample-data/security-policy.md"), "utf8")],
  ]);
  const results: CaseResult[] = dataset.retrieval.map((item) => {
    const vectors = item.vectorRankedIds.map((id) => candidate(id, documents.get(id) ?? ""));
    const keywords = item.keywordRankedIds.map((id) => candidate(id, documents.get(id) ?? ""));
    const ranked = fuseCandidates(vectors, keywords, 2);
    return { id: item.id, checks: retrievalChecks(item.expectedEvidenceIds, ranked.map((result) => result.id)) };
  });

  const prisma = createPrismaClient(databaseUrl);
  const saver = PostgresSaver.fromConnString(databaseUrl);
  const reviewer = await prisma.user.create({ data: {
    email: `evaluation-${randomUUID()}@example.local`, passwordHash: "scripted-evaluation-only", role: Role.REVIEWER,
  } });
  try {
    await saver.setup();
    for (const item of dataset.workflows) {
      const threadId = randomUUID();
      const investigation = await prisma.investigation.create({
        data: { cveId: dataset.cveId, threadId, status: "RUNNING" },
      });
      const tools: string[] = [];
      let modelCalls = 0;
      const evidence = (source: PublicEvidence["source"]): PublicEvidence => {
        tools.push(source);
        return {
          id: `${source}:fixture`, source, status: source === "nvd" || source === "cisa-kev" ? item.sourceStatus : "missing",
          url: `https://${source}.example.local`, fetchedAt: new Date().toISOString(),
          publishedAt: "2021-12-10T00:00:00Z",
          ...(source === "nvd" && item.sourceStatus === "found" ? {
            cvss: 10, packages: [{ name: "log4j-core", ecosystem: "maven", range: "< 2.17.1", fixedVersion: "2.17.1" }],
          } : {}),
          ...(source === "cisa-kev" && item.sourceStatus === "found" ? { knownExploited: true } : {}),
        };
      };
      const publicIntel = {
        nvd: async () => evidence("nvd"), cisa: async () => evidence("cisa-kev"),
        epss: async () => evidence("epss"), github: async () => evidence("github"),
        error: (source: PublicEvidence["source"]) => evidence(source),
      } as unknown as PublicIntelService;
      const inventoryTool = { list: async () => { tools.push("inventory"); return inventory; } } as InventoryToolService;
      const knowledge: KnowledgeEvidence[] = item.knowledgeIds.map((id) => ({
        ...candidate(id, documents.get(id) ?? ""), score: 1, vectorRank: 1, keywordRank: 1,
      }));
      const knowledgeTool = { find: async () => { tools.push("knowledge"); return knowledge; } } as unknown as KnowledgeToolService;
      const model = { generateDraft: async () => {
        modelCalls += 1;
        return {
          cveId: dataset.cveId, summary: `Scripted Log4j remediation v${modelCalls}`,
          priority: item.expectedPriority, affectedAssetIds: ["prod-api-01", "prod-billing-01"],
          actions: ["Upgrade log4j-core and verify deployment"], citations: [item.citationId],
        };
      } } as unknown as DeepSeekService;
      const telemetry = {
        run: async (_name: string, _metadata: unknown, operation: () => Promise<unknown>) => operation(),
        graphConfig: (id: string) => ({ configurable: { thread_id: id } }),
      } as unknown as BackendTelemetryService;
      const graph = new InvestigationGraphService(publicIntel, inventoryTool, knowledgeTool, model,
        prisma as unknown as PrismaService, { saver } as GraphCheckpointService, telemetry);
      try {
        let state = await graph.run(dataset.cveId, investigation.id, threadId);
        const checks: EvaluationCheck[] = [
          { name: "risk_classification", passed: state.risk?.priority === item.expectedPriority },
          { name: "citation_validation", passed: item.id === "invalid-citation"
            ? state.errors.includes("Draft citations are missing or invalid") : !state.errors.includes("Draft citations are missing or invalid") },
        ];
        if (item.decisions.length) {
          checks.push({ name: "review_interrupt", passed: await graph.isAwaitingReview(threadId) });
        }
        for (const action of item.decisions) {
          const proposalVersion = state.proposalVersion;
          state = await graph.resume(threadId, investigation.id, {
            action, proposalVersion, reviewerId: reviewer.id,
            ...(action === "APPROVE" ? {} : { comment: `Evaluation ${action.toLowerCase()}` }),
          });
        }
        const [stored, proposalCount, taskCount, auditCount] = await Promise.all([
          prisma.investigation.findUniqueOrThrow({ where: { id: investigation.id } }),
          prisma.remediationProposal.count({ where: { investigationId: investigation.id } }),
          prisma.remediationTask.count({ where: { investigationId: investigation.id } }),
          prisma.auditEvent.count({ where: { investigationId: investigation.id } }),
        ]);
        checks.push(...workflowChecks({
          status: stored.status, proposalCount, taskCount, auditCount, modelCalls, tools,
        }, {
          status: item.expectedStatus, proposals: item.expectedProposals, tasks: item.expectedTasks,
          audits: item.expectedAudits, modelCalls: item.expectedModelCalls,
        }));
        results.push({ id: item.id, checks });
      } finally {
        await saver.deleteThread(threadId);
        await prisma.remediationTask.deleteMany({ where: { investigationId: investigation.id } });
        await prisma.auditEvent.deleteMany({ where: { investigationId: investigation.id } });
        await prisma.approvalDecision.deleteMany({ where: { proposal: { investigationId: investigation.id } } });
        await prisma.remediationProposal.deleteMany({ where: { investigationId: investigation.id } });
        await prisma.investigation.delete({ where: { id: investigation.id } });
      }
    }
  } finally {
    await prisma.user.delete({ where: { id: reviewer.id } });
    await saver.end();
    await prisma.$disconnect();
  }
  const passed = results.every((result) => result.checks.every((check) => check.passed));
  const report = { datasetVersion: dataset.version, mode: "scripted", passed, cases: results };
  await mkdir(resolve("reports"), { recursive: true });
  await writeFile(resolve("reports/stage-7-evaluation.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Stage 7 evaluation: ${results.length} cases, ${results.flatMap((result) => result.checks).filter((check) => check.passed).length} checks passed; overall ${passed ? "PASS" : "FAIL"}`);
  if (process.env.LANGSMITH_EVAL_PUBLISH === "true") {
    if (!process.env.LANGSMITH_API_KEY) throw new Error("LANGSMITH_API_KEY is required to publish evaluation results");
    await publish(dataset.version, results, process.env.LANGSMITH_PROJECT ?? "vulnerability-copilot", process.env.LANGSMITH_API_KEY);
  }
  if (!passed) process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Evaluation failed");
  process.exitCode = 1;
});
