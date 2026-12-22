import { type KnowledgeCandidate } from "@copilot/shared";
import { fuseCandidates } from "./rrf";

function candidate(id: string): KnowledgeCandidate {
  return {
    id,
    documentId: id,
    versionId: id,
    version: 1,
    externalId: `${id}.md`,
    source: "file",
    type: "markdown",
    title: id,
    sourceUrl: null,
    text: id,
    page: null,
    publishedAt: null,
    rankScore: 0.5,
  };
}

it("fuses rankings, rewards agreement and returns stable evidence IDs", () => {
  const result = fuseCandidates(
    [candidate("semantic"), candidate("both")],
    [candidate("keyword"), candidate("both")],
    2,
  );
  expect(result.map((item) => item.id)).toEqual(["both", "keyword"]);
  expect(result[0]).toMatchObject({ vectorRank: 2, keywordRank: 2 });
  expect(result[0]).not.toHaveProperty("rankScore");
});
