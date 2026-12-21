import { Injectable } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class RemediationTasksService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const tasks = await this.prisma.remediationTask.findMany({
      select: {
        id: true, investigationId: true, proposalId: true, status: true,
        assignee: true, createdAt: true,
        proposal: { select: { content: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    return tasks.map(({ proposal, ...task }) => ({ ...task, proposal: proposal.content }));
  }
}
