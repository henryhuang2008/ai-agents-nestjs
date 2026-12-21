import { type KnowledgeCandidate } from "@copilot/shared";

export interface KnowledgeEvidence extends Omit<KnowledgeCandidate, "rankScore"> {
  score: number;
  vectorRank: number | null;
  keywordRank: number | null;
}

export function fuseCandidates(
  vector: KnowledgeCandidate[],
  keyword: KnowledgeCandidate[],
  limit: number,
): KnowledgeEvidence[] {
  const found = new Map<string, KnowledgeEvidence>();
  for (const [list, field] of [[vector, "vectorRank"], [keyword, "keywordRank"]] as const) {
    list.forEach((candidate, index) => {
      const existing = found.get(candidate.id) ?? {
        id: candidate.id,
        documentId: candidate.documentId,
        versionId: candidate.versionId,
        version: candidate.version,
        externalId: candidate.externalId,
        source: candidate.source,
        type: candidate.type,
        title: candidate.title,
        sourceUrl: candidate.sourceUrl,
        text: candidate.text,
        page: candidate.page,
        publishedAt: candidate.publishedAt,
        score: 0,
        vectorRank: null,
        keywordRank: null,
      };
      existing[field] = index + 1;
      existing.score += 1 / (60 + index + 1);
      found.set(candidate.id, existing);
    });
  }
  return [...found.values()]
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
    .slice(0, limit);
}
