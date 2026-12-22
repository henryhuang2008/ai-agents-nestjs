import { Prisma, PrismaClient } from "@prisma/client";
import { EMBEDDING_DIMENSIONS } from "./constants";

export type DocumentKind = "nvd" | "cisa-kev" | "markdown" | "text" | "pdf";

export interface KnowledgeFilters {
  source?: "nvd" | "cisa-kev" | "file";
  type?: DocumentKind;
  cveId?: string;
}

export interface KnowledgeCandidate {
  id: string;
  documentId: string;
  versionId: string;
  version: number;
  externalId: string;
  source: string;
  type: DocumentKind;
  title: string;
  sourceUrl: string | null;
  text: string;
  page: number | null;
  publishedAt: Date | null;
  rankScore: number;
}

const documentKind = Prisma.sql`
  CASE
    WHEN s.name = 'nvd' THEN 'nvd'
    WHEN s.name = 'cisa-kev' THEN 'cisa-kev'
    WHEN lower(d."externalId") LIKE '%.pdf' THEN 'pdf'
    WHEN lower(d."externalId") LIKE '%.txt' THEN 'text'
    ELSE 'markdown'
  END
`;

function conditions(filters: KnowledgeFilters): Prisma.Sql {
  const clauses: Prisma.Sql[] = [Prisma.sql`v.status = 'ACTIVE'`];
  if (filters.source) {
    clauses.push(Prisma.sql`s.name = ${filters.source}`);
  }
  if (filters.type) {
    clauses.push(Prisma.sql`${documentKind} = ${filters.type}`);
  }
  if (filters.cveId) {
    clauses.push(Prisma.sql`(
      upper(d."externalId") = ${filters.cveId.toUpperCase()}
      OR strpos(upper(c.text), ${filters.cveId.toUpperCase()}) > 0
    )`);
  }
  return Prisma.join(clauses, " AND ");
}

const selection = Prisma.sql`
  c.id, c."versionId", c.text, c.page,
  d.id AS "documentId", d."externalId", d.title, d."sourceUrl",
  v.version, v."publishedAt", s.name AS source,
  ${documentKind} AS type
`;

export async function searchVectorCandidates(
  prisma: PrismaClient,
  embedding: number[],
  filters: KnowledgeFilters,
  limit: number,
): Promise<KnowledgeCandidate[]> {
  if (embedding.length !== EMBEDDING_DIMENSIONS || embedding.some((value) => !Number.isFinite(value))) {
    throw new Error(`Query embedding must contain ${EMBEDDING_DIMENSIONS} finite values`);
  }
  const vector = JSON.stringify(embedding);
  return prisma.$queryRaw<KnowledgeCandidate[]>(Prisma.sql`
    SELECT ${selection}, 1 - (c.embedding <=> ${vector}::vector) AS "rankScore"
    FROM "DocumentChunk" c
    JOIN "DocumentVersion" v ON v.id = c."versionId"
    JOIN "Document" d ON d.id = v."documentId"
    JOIN "Source" s ON s.id = d."sourceId"
    WHERE ${conditions(filters)}
    ORDER BY c.embedding <=> ${vector}::vector, c.id
    LIMIT ${limit}
  `);
}

export async function searchKeywordCandidates(
  prisma: PrismaClient,
  query: string,
  filters: KnowledgeFilters,
  limit: number,
): Promise<KnowledgeCandidate[]> {
  const searchText = Prisma.sql`d.title || ' ' || d."externalId" || ' ' || c.text`;
  const terms = Prisma.sql`websearch_to_tsquery('english', ${query})`;
  const exact = Prisma.sql`
    CASE
      WHEN lower(d."externalId") = lower(${query}) THEN 4.0
      WHEN strpos(lower(d."externalId"), lower(${query})) > 0 THEN 2.0
      WHEN strpos(lower(d.title), lower(${query})) > 0 THEN 1.0
      WHEN strpos(lower(c.text), lower(${query})) > 0 THEN 0.5
      ELSE 0.0
    END
  `;
  return prisma.$queryRaw<KnowledgeCandidate[]>(Prisma.sql`
    SELECT ${selection},
      (ts_rank_cd(to_tsvector('english', ${searchText}), ${terms}) + ${exact})::double precision AS "rankScore"
    FROM "DocumentChunk" c
    JOIN "DocumentVersion" v ON v.id = c."versionId"
    JOIN "Document" d ON d.id = v."documentId"
    JOIN "Source" s ON s.id = d."sourceId"
    WHERE ${conditions(filters)}
      AND (to_tsvector('english', ${searchText}) @@ ${terms} OR ${exact} > 0)
    ORDER BY "rankScore" DESC, c.id
    LIMIT ${limit}
  `);
}
