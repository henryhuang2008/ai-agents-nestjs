import { PrismaService } from "../database/prisma.service";
import { KnowledgeSearchService } from "../knowledge/knowledge-search.service";
import { InventoryToolService, KnowledgeToolService } from "./investigation-tools.service";

it("exposes inventory and knowledge to the investigation graph", async () => {
  const inventory = new InventoryToolService({
    asset: { findMany: async () => [{ id: "asset-1", name: "prod", software: [] }] },
  } as unknown as PrismaService);
  expect(await inventory.list()).toMatchObject([{ id: "asset-1" }]);

  const queries: unknown[] = [];
  const knowledge = new KnowledgeToolService({
    search: async (query: unknown) => {
      queries.push(query);
      return [{ id: "chunk-1", text: "Patch guidance" }];
    },
  } as KnowledgeSearchService);
  const result = await knowledge.find("CVE-2021-44228");
  expect(result).toMatchObject([{ id: "chunk-1" }]);
  expect(queries).toEqual([{ query: "CVE-2021-44228 remediation security policy", source: "file", limit: 5 }]);
});
