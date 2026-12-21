import { ConflictException, ForbiddenException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { isDeepStrictEqual } from "node:util";
import { Annotation, Command, END, interrupt, START, StateGraph } from "@langchain/langgraph";
import { type RemediationDraft } from "../llm/remediation-draft.schema";
import { DeepSeekService } from "../llm/deepseek.service";
import { type KnowledgeEvidence } from "../knowledge/rrf";
import { PrismaService } from "../database/prisma.service";
import {
  assessAssets,
  assessRisk,
  isFreshEvidence,
  validateDraft,
  type AssetFinding,
  type InventoryAsset,
  type RiskAssessment,
} from "./investigation-policy";
import { InventoryToolService, KnowledgeToolService } from "./investigation-tools.service";
import { PublicIntelService, type PublicEvidence } from "./public-intel";
import { GraphCheckpointService } from "./graph-checkpoint.service";
import { reviewDecisionSchema, type ReviewDecision } from "./review-decision";
import { BackendTelemetryService } from "../observability/backend-telemetry.service";

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

const investigationState = Annotation.Root({
  cveId: Annotation<string>(),
  investigationId: Annotation<string>(),
  publicEvidence: Annotation<PublicEvidence[]>({ default: () => [], reducer: (_old, update) => update }),
  inventory: Annotation<InventoryAsset[]>({ default: () => [], reducer: (_old, update) => update }),
  inventoryAvailable: Annotation<boolean>({ default: () => false, reducer: (_old, update) => update }),
  knowledge: Annotation<KnowledgeEvidence[]>({ default: () => [], reducer: (_old, update) => update }),
  findings: Annotation<AssetFinding[]>({ default: () => [], reducer: (_old, update) => update }),
  risk: Annotation<RiskAssessment | null>({ default: () => null, reducer: (_old, update) => update }),
  proposal: Annotation<RemediationDraft | null>({ default: () => null, reducer: (_old, update) => update }),
  proposalVersion: Annotation<number>({ default: () => 0, reducer: (_old, update) => update }),
  decision: Annotation<ReviewDecision | null>({ default: () => null, reducer: (_old, update) => update }),
  feedback: Annotation<string | null>({ default: () => null, reducer: (_old, update) => update }),
  decisionOutcome: Annotation<string | null>({ default: () => null, reducer: (_old, update) => update }),
  canDraft: Annotation<boolean>({ default: () => false, reducer: (_old, update) => update }),
  errors: Annotation<string[]>({ default: () => [], reducer: (old, update) => old.concat(update) }),
});

export type InvestigationGraphResult = typeof investigationState.State;

@Injectable()
export class InvestigationGraphService {
  constructor(
    private readonly publicIntel: PublicIntelService,
    private readonly inventory: InventoryToolService,
    private readonly knowledge: KnowledgeToolService,
    private readonly deepSeek: DeepSeekService,
    private readonly prisma: PrismaService,
    private readonly checkpoint: GraphCheckpointService,
    private readonly telemetry: BackendTelemetryService,
  ) {}

  async run(cveId: string, investigationId: string, threadId: string): Promise<InvestigationGraphResult> {
    return this.telemetry.run("investigation.run", { investigationId, threadId }, () =>
      this.createGraph().invoke({ cveId, investigationId }, this.config(threadId, investigationId)));
  }

  async resume(threadId: string, investigationId: string, decision: ReviewDecision): Promise<InvestigationGraphResult> {
    return this.telemetry.run("investigation.resume", {
      investigationId, threadId, proposalVersion: decision.proposalVersion,
    }, () => this.createGraph().invoke(new Command({ resume: decision }), this.config(threadId, investigationId)));
  }

  async isAwaitingReview(threadId: string): Promise<boolean> {
    const state = await this.createGraph().getState(this.config(threadId));
    return state.next.includes("review");
  }

  diagram(): string {
    return this.createGraph().getGraph().drawMermaid();
  }

  private config(threadId: string, investigationId = "") {
    return this.telemetry.graphConfig(threadId, investigationId);
  }

  private createGraph() {
    return new StateGraph(investigationState)
      .addNode("collect_public", async (state) => {
        const cveId = state.cveId;
        const sources = ["nvd", "cisa-kev", "epss", "github"] as const;
        const calls = [
          this.telemetry.run("tool.nvd", { investigationId: state.investigationId, tool: "nvd" }, () => this.publicIntel.nvd(cveId)),
          this.telemetry.run("tool.cisa", { investigationId: state.investigationId, tool: "cisa-kev" }, () => this.publicIntel.cisa(cveId)),
          this.telemetry.run("tool.epss", { investigationId: state.investigationId, tool: "epss" }, () => this.publicIntel.epss(cveId)),
          this.telemetry.run("tool.github", { investigationId: state.investigationId, tool: "github" }, () => this.publicIntel.github(cveId)),
        ];
        const settled = await Promise.allSettled(calls);
        const publicEvidence = settled.map((result, index) =>
          result.status === "fulfilled" ? result.value
            : this.publicIntel.error(sources[index], cveId, result.reason));
        await Promise.all(publicEvidence.map((item) => this.telemetry.run("tool.outcome", {
          investigationId: state.investigationId, tool: item.source, source: item.source,
          status: item.status,
        }, async () => undefined)));
        return {
          publicEvidence,
          errors: [
            ...publicEvidence.filter((item) => item.status === "error")
              .map((item) => `${item.source}: ${item.error}`),
            ...publicEvidence.filter((item) => item.status === "found" && !isFreshEvidence(item))
              .map((item) => `${item.source}: stale evidence`),
          ],
        };
      })
      .addNode("collect_inventory", async (state) => {
        try {
          const inventory = await this.telemetry.run("tool.inventory", {
            investigationId: state.investigationId, tool: "inventory",
          }, () => this.inventory.list());
          return { inventory, inventoryAvailable: true };
        } catch {
          return { inventory: [], inventoryAvailable: false, errors: ["inventory: lookup unavailable"] };
        }
      })
      .addNode("collect_knowledge", async (state) => {
        try {
          return { knowledge: await this.telemetry.run("tool.knowledge", {
            investigationId: state.investigationId, tool: "knowledge",
          }, () => this.knowledge.find(state.cveId)) };
        } catch {
          return { knowledge: [], errors: ["knowledge: retrieval unavailable"] };
        }
      })
      .addNode("assess", (state) => {
        const findings = assessAssets(state.inventory, state.publicEvidence);
        const risk = assessRisk(findings, state.publicEvidence);
        const hasEvidence = state.publicEvidence.some(isFreshEvidence)
          || state.knowledge.length > 0;
        return {
          findings,
          risk,
          canDraft: state.inventoryAvailable && hasEvidence,
          errors: !state.inventoryAvailable ? ["Cannot draft without inventory"]
            : !hasEvidence ? ["Cannot draft without usable evidence"] : [],
        };
      })
      .addNode("draft", async (state) => {
        const prompt = this.prompt(state);
        try {
          const proposal = await this.deepSeek.generateDraft(prompt);
          const errors = validateDraft(
            proposal,
            state.cveId,
            state.risk!,
            state.findings,
            state.publicEvidence,
            state.knowledge,
          );
          return errors.length ? { proposal: null, errors } : { proposal };
        } catch (error) {
          return { proposal: null, errors: [`draft: ${this.message(error)}`] };
        }
      })
      .addNode("publish_proposal", async (state) => this.publishProposal(state))
      .addNode("finish_failed", async (state) => {
        await this.prisma.investigation.update({
          where: { id: state.investigationId },
          data: {
            status: "FAILED",
            evidence: json({ public: state.publicEvidence, knowledge: state.knowledge, errors: state.errors }),
            findings: json({ assets: state.findings, risk: state.risk, errors: state.errors }),
          },
        });
        return {};
      })
      .addNode("review", (state) => ({
        decision: interrupt({
          investigationId: state.investigationId,
          proposalVersion: state.proposalVersion,
          proposal: state.proposal,
        }, { responseSchema: reviewDecisionSchema }) as ReviewDecision,
      }))
      .addNode("apply_decision", async (state) => this.applyDecision(state))
      .addEdge(START, "collect_public")
      .addEdge(START, "collect_inventory")
      .addEdge(START, "collect_knowledge")
      .addEdge(["collect_public", "collect_inventory", "collect_knowledge"], "assess")
      .addConditionalEdges("assess", (state) => state.canDraft ? "draft" : "finish_failed", ["draft", "finish_failed"])
      .addConditionalEdges("draft", (state) => state.proposal ? "publish_proposal" : "finish_failed", ["publish_proposal", "finish_failed"])
      .addEdge("finish_failed", END)
      .addEdge("publish_proposal", "review")
      .addEdge("review", "apply_decision")
      .addConditionalEdges("apply_decision", (state) => state.decisionOutcome === "REVISE" ? "draft" : END, ["draft", END])
      .compile({ checkpointer: this.checkpoint.saver });
  }

  private async publishProposal(state: InvestigationGraphResult): Promise<{ proposalVersion: number }> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT id FROM "Investigation" WHERE id = ${state.investigationId} FOR UPDATE`;
      const latest = await transaction.remediationProposal.findFirst({
        where: { investigationId: state.investigationId },
        orderBy: { version: "desc" },
        select: { version: true, content: true },
      });
      const proposalVersion = state.proposalVersion + 1;
      if (latest?.version === proposalVersion && isDeepStrictEqual(latest.content, state.proposal)) {
        return { proposalVersion };
      }
      if ((latest?.version ?? 0) !== state.proposalVersion) {
        throw new ConflictException("Proposal version changed before publication");
      }
      await transaction.remediationProposal.create({
        data: {
          investigationId: state.investigationId,
          version: proposalVersion,
          content: json(state.proposal),
        },
      });
      await transaction.investigation.update({
        where: { id: state.investigationId },
        data: {
          status: "AWAITING_REVIEW",
          evidence: json({ public: state.publicEvidence, knowledge: state.knowledge, errors: state.errors }),
          findings: json({ assets: state.findings, risk: state.risk, errors: state.errors }),
        },
      });
      return { proposalVersion };
    });
  }

  private async applyDecision(state: InvestigationGraphResult): Promise<{
    feedback: string | null;
    proposal: null;
    decisionOutcome: string;
  }> {
    const decision = reviewDecisionSchema.parse(state.decision);
    const outcome = await this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT id FROM "Investigation" WHERE id = ${state.investigationId} FOR UPDATE`;
      const investigation = await transaction.investigation.findUniqueOrThrow({
        where: { id: state.investigationId },
        select: { status: true },
      });
      const latest = await transaction.remediationProposal.findFirstOrThrow({
        where: { investigationId: state.investigationId },
        orderBy: { version: "desc" },
        select: { id: true, version: true },
      });
      const reviewedProposal = await transaction.remediationProposal.findUnique({
        where: {
          investigationId_version: {
            investigationId: state.investigationId,
            version: decision.proposalVersion,
          },
        },
        select: { id: true },
      });
      const existing = await transaction.approvalDecision.findFirst({
        where: {
          proposalId: reviewedProposal?.id ?? "",
          reviewerId: decision.reviewerId,
          action: decision.action,
        },
      });
      if (existing && decision.action !== "REVISE") return decision.action;
      if (existing && latest.version > decision.proposalVersion) return "ALREADY_REVISED";
      if (existing && decision.action === "REVISE"
        && latest.version === decision.proposalVersion && investigation.status === "RUNNING") {
        return "REVISE";
      }
      if (investigation.status !== "AWAITING_REVIEW" || latest.version !== decision.proposalVersion) {
        throw new ConflictException("Proposal is no longer awaiting this decision");
      }
      const reviewer = await transaction.user.findUnique({
        where: { id: decision.reviewerId }, select: { role: true },
      });
      if (reviewer?.role !== "REVIEWER" && reviewer?.role !== "ADMIN") {
        throw new ForbiddenException("Reviewer role required");
      }
      await transaction.approvalDecision.create({
        data: {
          proposalId: latest.id,
          reviewerId: decision.reviewerId,
          action: decision.action,
          comment: decision.comment,
        },
      });
      await transaction.auditEvent.create({
        data: {
          investigationId: state.investigationId,
          actorId: decision.reviewerId,
          type: `PROPOSAL_${decision.action}`,
          details: json({ proposalId: latest.id, proposalVersion: latest.version, comment: decision.comment ?? null }),
        },
      });
      if (decision.action === "APPROVE") {
        await transaction.remediationTask.upsert({
          where: { proposalId: latest.id },
          create: { proposalId: latest.id, investigationId: state.investigationId },
          update: {},
        });
      }
      await transaction.investigation.update({
        where: { id: state.investigationId },
        data: {
          status: decision.action === "APPROVE" ? "APPROVED"
            : decision.action === "REJECT" ? "REJECTED" : "RUNNING",
        },
      });
      return decision.action;
    });
    return {
      feedback: outcome === "REVISE" ? decision.comment ?? null : null,
      proposal: null,
      decisionOutcome: outcome,
    };
  }

  private prompt(state: InvestigationGraphResult): string {
    const sourceEvidence = state.publicEvidence.filter(isFreshEvidence);
    const knowledge = state.knowledge.map((item) => ({
      id: item.id,
      title: item.title,
      text: item.text.slice(0, 1_200),
      sourceUrl: item.sourceUrl,
    }));
    return [
      "Draft a remediation proposal as structured output.",
      `CVE: ${state.cveId}. Priority must be ${state.risk?.priority}.`,
      "Only include confirmed or potentially affected asset IDs.",
      "Citations must be IDs from the public or internal evidence below. Include at least one citation.",
      "Do not invent facts, asset IDs, or citations. Mention uncertainty in the summary.",
      state.feedback ? `Reviewer feedback for revision: ${state.feedback}` : "",
      JSON.stringify({
        publicEvidence: sourceEvidence,
        internalEvidence: knowledge,
        findings: state.findings,
        risk: state.risk,
        errors: state.errors,
      }),
    ].join("\n");
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : "Unknown error";
  }
}
