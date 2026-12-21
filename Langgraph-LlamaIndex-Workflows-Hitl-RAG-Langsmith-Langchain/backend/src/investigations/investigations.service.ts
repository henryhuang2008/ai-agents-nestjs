import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../database/prisma.service";
import { InvestigationGraphService } from "./investigation-graph.service";
import { type ReviewDecision } from "./review-decision";

@Injectable()
export class InvestigationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly graph: InvestigationGraphService,
  ) {}

  async create(cveId: string) {
    const investigation = await this.prisma.investigation.create({
      data: { cveId, threadId: randomUUID(), status: "RUNNING" },
    });
    try {
      await this.graph.run(cveId, investigation.id, investigation.threadId);
    } catch {
      await this.prisma.investigation.update({
        where: { id: investigation.id },
        data: {
          status: "FAILED",
          findings: { errors: ["Investigation processing failed"] },
        },
      });
    }
    return this.get(investigation.id);
  }

  async decide(id: string, decision: Omit<ReviewDecision, "reviewerId">, reviewerId: string) {
    if (decision.action !== "APPROVE" && !decision.comment?.trim()) {
      throw new BadRequestException("A comment is required for revise and reject decisions");
    }
    const investigation = await this.prisma.investigation.findUnique({
      where: { id },
      select: {
        status: true,
        threadId: true,
        proposals: { orderBy: { version: "desc" }, take: 1, select: { version: true } },
      },
    });
    if (!investigation) throw new NotFoundException("Investigation not found");
    if (investigation.status !== "AWAITING_REVIEW"
      || investigation.proposals[0]?.version !== decision.proposalVersion
      || !await this.graph.isAwaitingReview(investigation.threadId)) {
      throw new ConflictException("Proposal is no longer awaiting this decision");
    }
    await this.graph.resume(investigation.threadId, id, { ...decision, reviewerId });
    return this.get(id);
  }

  async auditEvents(id: string) {
    await this.get(id);
    return this.prisma.auditEvent.findMany({
      where: { investigationId: id },
      select: {
        id: true, type: true, actorId: true, details: true, createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async get(id: string) {
    const investigation = await this.prisma.investigation.findUnique({
      where: { id },
      select: {
        id: true,
        cveId: true,
        threadId: true,
        status: true,
        evidence: true,
        findings: true,
        createdAt: true,
        updatedAt: true,
        proposals: {
          select: { id: true, version: true, content: true, createdAt: true },
          orderBy: { version: "desc" },
          take: 1,
        },
      },
    });
    if (!investigation) throw new NotFoundException("Investigation not found");
    const { proposals, ...detail } = investigation;
    return { ...detail, proposal: proposals[0] ?? null };
  }
}
