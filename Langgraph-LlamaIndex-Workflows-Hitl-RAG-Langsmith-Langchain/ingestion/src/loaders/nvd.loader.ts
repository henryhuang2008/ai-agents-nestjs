import { Injectable } from "@nestjs/common";
import { fetchJson } from "./fetch-json";
import { SourceBatch, SourceDocument } from "./source-loader";

interface NvdRecord {
  cve: {
    id: string;
    published?: string;
    lastModified?: string;
    descriptions?: Array<{ lang: string; value: string }>;
    references?: Array<{ url: string }>;
    metrics?: { cvssMetricV31?: Array<{ cvssData?: { baseScore?: number } }> };
  };
}

interface NvdResponse {
  totalResults: number;
  startIndex: number;
  vulnerabilities: NvdRecord[];
}

interface NvdCursor {
  windowStart: string;
  windowEnd: string;
  startIndex: number;
}

@Injectable()
export class NvdLoader {
  async load(cursor: string | null, limit: number, request: typeof fetch = fetch): Promise<SourceBatch> {
    const state = this.parseCursor(cursor);
    const url = new URL("https://services.nvd.nist.gov/rest/json/cves/2.0");
    url.searchParams.set("lastModStartDate", state.windowStart);
    url.searchParams.set("lastModEndDate", state.windowEnd);
    url.searchParams.set("startIndex", String(state.startIndex));
    url.searchParams.set("resultsPerPage", String(limit));
    const response = await fetchJson<NvdResponse>(url, request);
    const documents = response.vulnerabilities.map((record) => this.normalize(record));
    const nextIndex = response.startIndex + documents.length;
    const complete = nextIndex >= response.totalResults;
    return {
      documents,
      cursor: complete
        ? JSON.stringify({ lastSyncedAt: state.windowEnd })
        : JSON.stringify({ ...state, startIndex: nextIndex }),
      complete,
    };
  }

  private parseCursor(cursor: string | null): NvdCursor {
    const now = new Date();
    if (!cursor) {
      return {
        windowStart: new Date(now.getTime() - 24 * 60 * 60 * 1_000).toISOString(),
        windowEnd: now.toISOString(),
        startIndex: 0,
      };
    }
    const parsed = JSON.parse(cursor) as NvdCursor | { lastSyncedAt: string };
    if ("startIndex" in parsed) {
      return parsed;
    }
    return {
      windowStart: parsed.lastSyncedAt,
      windowEnd: now.toISOString(),
      startIndex: 0,
    };
  }

  private normalize(record: NvdRecord): SourceDocument {
    const cve = record.cve;
    const description = cve.descriptions?.find((item) => item.lang === "en")?.value ?? "";
    const score = cve.metrics?.cvssMetricV31?.[0]?.cvssData?.baseScore;
    const references = cve.references?.slice(0, 5).map((item) => item.url) ?? [];
    return {
      externalId: cve.id,
      title: cve.id,
      sourceUrl: `https://nvd.nist.gov/vuln/detail/${cve.id}`,
      pages: [{
        text: [
          `${cve.id}: ${description}`,
          cve.published ? `Published: ${cve.published}` : "",
          cve.lastModified ? `Last modified: ${cve.lastModified}` : "",
          score === undefined ? "" : `CVSS 3.1 base score: ${score}`,
          references.length ? `References: ${references.join(", ")}` : "",
        ].filter(Boolean).join("\n"),
      }],
    };
  }
}
