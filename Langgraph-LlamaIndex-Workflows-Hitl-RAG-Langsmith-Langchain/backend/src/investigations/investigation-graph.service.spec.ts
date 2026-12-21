import { Criticality, Environment } from "@prisma/client";
import { MemorySaver } from "@langchain/langgraph";
import { PrismaService } from "../database/prisma.service";
import { DeepSeekService } from "../llm/deepseek.service";
import { GraphCheckpointService } from "./graph-checkpoint.service";
import { BackendTelemetryService } from "../observability/backend-telemetry.service";
import { InvestigationGraphService } from "./investigation-graph.service";
import { InventoryToolService, KnowledgeToolService } from "./investigation-tools.service";
import { PublicIntelService, type PublicEvidence } from "./public-intel";

const cveId = "CVE-2021-44228";
const found: PublicEvidence = {
  id: "nvd:fixture", source: "nvd", status: "found", url: "https://nvd.test",
  fetchedAt: new Date().toISOString(), publishedAt: "2021-12-10T00:00:00Z",
  cvss: 10, packages: [{ name: "log4j-core", ecosystem: "maven", range: "< 2.17.1", fixedVersion: "2.17.1" }],
};
const missing = (source: PublicEvidence["source"]): PublicEvidence => ({
  id: `${source}:fixture`, source, status: "missing", url: "https://example.test",
  fetchedAt: new Date().toISOString(), publishedAt: null,
});

function graph(options: { noEvidence?: boolean; badCitation?: boolean; unavailable?: boolean; publicError?: boolean } = {}) {
  let calls = 0;
  const publicIntel = {
    nvd: async () => {
      if (options.publicError) throw new Error("NVD unavailable");
      return options.noEvidence ? missing("nvd") : found;
    },
    cisa: async () => missing("cisa-kev"),
    epss: async () => missing("epss"),
    github: async () => missing("github"),
    error: (source: PublicEvidence["source"], _cveId: string, error: Error) => ({
      ...missing(source), status: "error", error: error.message,
    }),
  } as unknown as PublicIntelService;
  const inventory = {
    list: async () => {
      if (options.unavailable) throw new Error("inventory offline");
      return [{
        id: "asset-1", name: "production API", environment: Environment.PRODUCTION,
        criticality: Criticality.HIGH,
        software: [{ name: "log4j-core", version: "2.14.1", ecosystem: "maven" }],
      }];
    },
  } as InventoryToolService;
  const knowledge = { find: async () => [] } as unknown as KnowledgeToolService;
  const deepSeek = {
    generateDraft: async () => {
      calls += 1;
      return {
        cveId,
        summary: "Patch production Log4j",
        priority: "HIGH" as const,
        affectedAssetIds: ["asset-1"],
        actions: ["Upgrade log4j-core"],
        citations: [options.badCitation ? "invented" : "nvd:fixture"],
      };
    },
  } as DeepSeekService;
  const storedProposals: Array<{ version: number; content: unknown }> = [];
  const prisma = {
    investigation: { update: async () => ({}) },
    $transaction: async (callback: (transaction: unknown) => Promise<unknown>) => callback({
      $queryRaw: async () => [{ id: "investigation-1" }],
      remediationProposal: {
        findFirst: async () => storedProposals.at(-1) ?? null,
        create: async ({ data }: { data: { version: number; content: unknown } }) => {
          storedProposals.push(data);
          return data;
        },
      },
      investigation: { update: async () => ({}) },
    }),
  } as unknown as PrismaService;
  const checkpoint = { saver: new MemorySaver() } as unknown as GraphCheckpointService;
  const telemetry = {
    run: async (_name: string, _metadata: unknown, operation: () => Promise<unknown>) => operation(),
    graphConfig: (threadId: string) => ({ configurable: { thread_id: threadId } }),
  } as unknown as BackendTelemetryService;
  return {
    service: new InvestigationGraphService(publicIntel, inventory, knowledge, deepSeek, prisma, checkpoint, telemetry),
    calls: () => calls,
  };
}

it("runs parallel evidence collection through a validated proposal", async () => {
  const fixture = graph();
  expect(fixture.service.diagram()).toContain("collect_public");
  const result = await fixture.service.run(cveId, "investigation-1", "thread-1");
  expect(result.findings).toMatchObject([{ status: "CONFIRMED", assetId: "asset-1" }]);
  expect(result.risk?.priority).toBe("HIGH");
  expect(result.proposal?.citations).toEqual(["nvd:fixture"]);
  expect(await fixture.service.isAwaitingReview("thread-1")).toBe(true);
  expect(fixture.calls()).toBe(1);
});

it("skips model work when evidence or inventory is missing", async () => {
  for (const options of [{ noEvidence: true }, { unavailable: true }]) {
    const fixture = graph(options);
    const result = await fixture.service.run(cveId, "investigation-1", "thread-1");
    expect(result.proposal).toBeNull();
    expect(result.errors.length).toBeGreaterThan(0);
    expect(fixture.calls()).toBe(0);
  }
});

it("rejects unsupported citations without retrying DeepSeek", async () => {
  const fixture = graph({ badCitation: true });
  const result = await fixture.service.run(cveId, "investigation-1", "thread-1");
  expect(result.proposal).toBeNull();
  expect(result.errors).toContain("Draft citations are missing or invalid");
  expect(fixture.calls()).toBe(1);
});

it("keeps public tool failures in evidence without making a model call", async () => {
  const fixture = graph({ publicError: true });
  const result = await fixture.service.run(cveId, "investigation-1", "thread-1");
  expect(result.publicEvidence[0]).toMatchObject({ source: "nvd", status: "error", error: "NVD unavailable" });
  expect(result.errors).toContain("nvd: NVD unavailable");
  expect(fixture.calls()).toBe(0);
});
