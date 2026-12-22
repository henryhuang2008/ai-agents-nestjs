# Stage 4 retrieval

`POST /knowledge/search` searches only `ACTIVE` document versions. The route requires a JWT and accepts `query`, optional `limit` (1–20, default 5), `source` (`nvd`, `cisa-kev`, `file`), `type` (`nvd`, `cisa-kev`, `markdown`, `text`, `pdf`), and `cveId`. Its response contains chunk evidence IDs, document and version IDs, text, title, original URL, source, type, PDF page, publication time, fusion score, and the semantic and keyword candidate ranks. These IDs and version fields can be used as citations in Stage 5.

The shared database layer runs two parameterized searches over PostgreSQL. pgvector cosine distance returns semantic candidates from the 1024-dimensional index. PostgreSQL full-text ranking and exact substring checks return CVE, package, and document-term candidates. Both searches apply the same source, type, CVE, and active-version filters. Reciprocal Rank Fusion combines the two lists with `1 / (60 + rank)` and returns at most the requested number of chunks. Candidate counts are bounded to 20–80 per search. The knowledge service returns versioned evidence with citation metadata directly to the investigation graph and REST API.

Example request:

```json
{
  "query": "CVE-2021-44228 log4j remediation",
  "limit": 5,
  "source": "file",
  "type": "markdown",
  "cveId": "CVE-2021-44228"
}
```

The fixture evaluation in `backend/src/knowledge/knowledge-search.service.spec.ts` checks three top-one queries: `log4j-core patch` and `software exposure fix` against the active runbook, and `CVE-2021-44228` against the NVD fixture. All three returned the expected version at rank 1. The test also checks exact filters, empty results, superseded-version exclusion, and citation metadata. This is a small deterministic baseline, so it does not justify adding a dedicated reranker yet. Reassess after a larger labeled evaluation set exists.

One live `security policy remediation` Qwen query embedding returned the Stage 3 `security-policy.md` active version from pgvector. Query and ingestion use the same Bailian model configuration and 1024 dimensions. Stage 4 used zero DeepSeek requests.
