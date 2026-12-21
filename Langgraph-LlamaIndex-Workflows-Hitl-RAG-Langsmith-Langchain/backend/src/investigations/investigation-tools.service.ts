import { Injectable } from "@nestjs/common";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { PrismaService } from "../database/prisma.service";
import { KnowledgeSearchService } from "../knowledge/knowledge-search.service";
import { type InventoryAsset } from "./investigation-policy";

@Injectable()
export class InventoryToolService {
  constructor(private readonly prisma: PrismaService) {}

  list(): Promise<InventoryAsset[]> {
    return this.prisma.asset.findMany({
      select: {
        id: true,
        name: true,
        environment: true,
        criticality: true,
        software: { select: { name: true, version: true, ecosystem: true } },
      },
      orderBy: { name: "asc" },
    });
  }

  tool() {
    return tool(async () => JSON.stringify(await this.list()), {
      name: "company_inventory",
      description: "List company assets and installed software versions",
      schema: z.object({}),
    });
  }
}

@Injectable()
export class KnowledgeToolService {
  constructor(private readonly search: KnowledgeSearchService) {}

  find(cveId: string) {
    return this.search.search({
      query: `${cveId} remediation security policy`,
      source: "file",
      limit: 5,
    });
  }

  tool() {
    return tool(async ({ cveId }) => JSON.stringify(await this.find(cveId)), {
      name: "internal_knowledge",
      description: "Find internal remediation guidance and policy citations",
      schema: z.object({ cveId: z.string().regex(/^CVE-\d{4}-\d{4,}$/) }),
    });
  }
}
