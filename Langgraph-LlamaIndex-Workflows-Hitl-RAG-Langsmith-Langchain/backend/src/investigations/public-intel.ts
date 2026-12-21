import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { tool } from "@langchain/core/tools";
import { z } from "zod";

export interface AffectedPackage {
  name: string;
  ecosystem: string | null;
  range: string | null;
  fixedVersion: string | null;
}

export interface PublicEvidence {
  id: string;
  source: "nvd" | "cisa-kev" | "epss" | "github";
  url: string;
  fetchedAt: string;
  publishedAt: string | null;
  status: "found" | "missing" | "error";
  error?: string;
  title?: string;
  summary?: string;
  cvss?: number;
  knownExploited?: boolean;
  epss?: number;
  packages?: AffectedPackage[];
}

export async function fetchPublicJson<T>(
  url: string,
  request: typeof fetch = fetch,
  headers: Record<string, string> = {},
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await request(url, {
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) return response.json() as Promise<T>;
      if (response.status === 404) throw new Error("HTTP 404");
      if (response.status !== 429 && response.status < 500) {
        throw new Error(`HTTP ${response.status}`);
      }
      if (attempt === 1) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      if (attempt === 1 || (error instanceof Error && /^HTTP 4(?!29)/.test(error.message))) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
  }
  throw new Error("Public API request failed");
}

interface NvdResponse {
  vulnerabilities?: Array<{ cve: {
    id: string;
    published?: string;
    lastModified?: string;
    descriptions?: Array<{ lang: string; value: string }>;
    metrics?: {
      cvssMetricV40?: Array<{ cvssData?: { baseScore?: number } }>;
      cvssMetricV31?: Array<{ cvssData?: { baseScore?: number } }>;
      cvssMetricV30?: Array<{ cvssData?: { baseScore?: number } }>;
    };
    configurations?: Array<{ nodes?: Array<{ cpeMatch?: Array<{
      vulnerable?: boolean;
      criteria: string;
      versionStartIncluding?: string;
      versionStartExcluding?: string;
      versionEndIncluding?: string;
      versionEndExcluding?: string;
    }> }> }>;
  } }>;
}

interface CisaResponse {
  vulnerabilities?: Array<{
    cveID: string;
    vulnerabilityName: string;
    dateAdded: string;
    shortDescription: string;
    requiredAction: string;
  }>;
}

interface EpssResponse {
  data?: Array<{ cve: string; epss: string; date: string }>;
}

interface GithubAdvisory {
  ghsa_id: string;
  html_url: string;
  published_at?: string;
  summary?: string;
  vulnerabilities?: Array<{
    package?: { ecosystem?: string; name?: string };
    vulnerable_version_range?: string;
    first_patched_version?: { identifier?: string };
  }>;
}

const cveSchema = z.object({ cveId: z.string().regex(/^CVE-\d{4}-\d{4,}$/) });

@Injectable()
export class PublicIntelService {
  constructor(private readonly config: ConfigService) {}

  async nvd(cveId: string, request: typeof fetch = fetch): Promise<PublicEvidence> {
    const url = `https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${encodeURIComponent(cveId)}`;
    const response = await fetchPublicJson<NvdResponse>(url, request);
    const cve = response.vulnerabilities?.[0]?.cve;
    if (!cve) return this.missing("nvd", url);
    const packages = cve.configurations?.flatMap((configuration) =>
      configuration.nodes?.flatMap((node) => node.cpeMatch ?? []) ?? [])
      .filter((match) => match.vulnerable)
      .map((match): AffectedPackage => {
        const parts = match.criteria.split(":");
        const comparators = [
          match.versionStartIncluding && `>= ${match.versionStartIncluding}`,
          match.versionStartExcluding && `> ${match.versionStartExcluding}`,
          match.versionEndIncluding && `<= ${match.versionEndIncluding}`,
          match.versionEndExcluding && `< ${match.versionEndExcluding}`,
        ].filter(Boolean);
        return {
          name: parts[4] ?? "",
          ecosystem: null,
          range: comparators.length ? comparators.join(", ") : parts[5] && parts[5] !== "*" ? `= ${parts[5]}` : null,
          fixedVersion: null,
        };
      }) ?? [];
    return {
      ...this.base("nvd", url, cve.lastModified ?? cve.published ?? null),
      status: "found",
      title: cveId,
      summary: cve.descriptions?.find((item) => item.lang === "en")?.value,
      cvss: cve.metrics?.cvssMetricV40?.[0]?.cvssData?.baseScore
        ?? cve.metrics?.cvssMetricV31?.[0]?.cvssData?.baseScore
        ?? cve.metrics?.cvssMetricV30?.[0]?.cvssData?.baseScore,
      packages,
    };
  }

  async cisa(cveId: string, request: typeof fetch = fetch): Promise<PublicEvidence> {
    const url = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";
    const response = await fetchPublicJson<CisaResponse>(url, request);
    const item = response.vulnerabilities?.find((record) => record.cveID === cveId);
    if (!item) return this.missing("cisa-kev", url);
    return {
      ...this.base("cisa-kev", url, item.dateAdded),
      status: "found",
      title: item.vulnerabilityName,
      summary: `${item.shortDescription} Required action: ${item.requiredAction}`,
      knownExploited: true,
    };
  }

  async epss(cveId: string, request: typeof fetch = fetch): Promise<PublicEvidence> {
    const url = `https://api.first.org/data/v1/epss?cve=${encodeURIComponent(cveId)}`;
    const response = await fetchPublicJson<EpssResponse>(url, request);
    const item = response.data?.find((record) => record.cve === cveId);
    if (!item) return this.missing("epss", url);
    const score = Number(item.epss);
    if (!Number.isFinite(score) || score < 0 || score > 1) throw new Error("Invalid EPSS score");
    return { ...this.base("epss", url, item.date), status: "found", epss: score };
  }

  async github(cveId: string, request: typeof fetch = fetch): Promise<PublicEvidence> {
    const url = `https://api.github.com/advisories?cve_id=${encodeURIComponent(cveId)}&per_page=20`;
    const token = this.config.get<string>("GITHUB_TOKEN");
    const headers = {
      Accept: "application/vnd.github+json",
      "User-Agent": "vulnerability-copilot",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const response = await fetchPublicJson<GithubAdvisory[]>(url, request, headers);
    if (!response.length) return this.missing("github", url);
    const packages = response.flatMap((advisory) => advisory.vulnerabilities ?? [])
      .filter((item) => item.package?.name)
      .map((item): AffectedPackage => ({
        name: item.package!.name!,
        ecosystem: item.package?.ecosystem ?? null,
        range: item.vulnerable_version_range ?? null,
        fixedVersion: item.first_patched_version?.identifier ?? null,
      }));
    return {
      ...this.base("github", response[0].html_url, response[0].published_at ?? null),
      status: "found",
      title: response[0].ghsa_id,
      summary: response.map((item) => item.summary).filter(Boolean).join("; "),
      packages,
    };
  }

  tools() {
    return [
      tool(async ({ cveId }) => JSON.stringify(await this.nvd(cveId)), { name: "nvd_details", description: "Get NVD CVE details", schema: cveSchema }),
      tool(async ({ cveId }) => JSON.stringify(await this.cisa(cveId)), { name: "cisa_kev", description: "Check the CISA known exploited catalog", schema: cveSchema }),
      tool(async ({ cveId }) => JSON.stringify(await this.epss(cveId)), { name: "first_epss", description: "Get FIRST EPSS probability and date", schema: cveSchema }),
      tool(async ({ cveId }) => JSON.stringify(await this.github(cveId)), { name: "github_advisories", description: "Find GitHub advisories and vulnerable packages", schema: cveSchema }),
    ];
  }

  error(source: PublicEvidence["source"], cveId: string, error: unknown): PublicEvidence {
    const url = source === "nvd"
      ? `https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${encodeURIComponent(cveId)}`
      : source === "cisa-kev"
        ? "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"
        : source === "epss"
          ? `https://api.first.org/data/v1/epss?cve=${encodeURIComponent(cveId)}`
          : `https://api.github.com/advisories?cve_id=${encodeURIComponent(cveId)}`;
    return {
      ...this.base(source, url, null),
      status: "error",
      error: error instanceof Error ? error.message : "Unknown public API error",
    };
  }

  private missing(source: PublicEvidence["source"], url: string): PublicEvidence {
    return { ...this.base(source, url, null), status: "missing" };
  }

  private base(source: PublicEvidence["source"], url: string, publishedAt: string | null) {
    return { id: `${source}:${url}`, source, url, fetchedAt: new Date().toISOString(), publishedAt };
  }
}
