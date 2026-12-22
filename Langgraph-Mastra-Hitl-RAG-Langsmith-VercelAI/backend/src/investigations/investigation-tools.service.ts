import { Injectable } from "@nestjs/common";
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

}
