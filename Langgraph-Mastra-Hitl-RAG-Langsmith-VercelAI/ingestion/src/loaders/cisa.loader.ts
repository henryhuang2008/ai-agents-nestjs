import { Injectable } from "@nestjs/common";
import { fetchJson } from "./fetch-json";
import { SourceBatch, SourceDocument } from "./source-loader";

interface KevRecord {
  cveID: string;
  vendorProject: string;
  product: string;
  vulnerabilityName: string;
  dateAdded: string;
  shortDescription: string;
  requiredAction: string;
  dueDate: string;
  knownRansomwareCampaignUse?: string;
}

interface KevFeed {
  catalogVersion: string;
  vulnerabilities: KevRecord[];
}

@Injectable()
export class CisaLoader {
  async load(cursor: string | null, limit: number, request: typeof fetch = fetch): Promise<SourceBatch> {
    const feed = await fetchJson<KevFeed>(
      "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
      request,
    );
    const previous = cursor ? JSON.parse(cursor) as { catalogVersion: string; offset: number } : null;
    const offset = previous?.catalogVersion === feed.catalogVersion ? previous.offset : 0;
    const ordered = [...feed.vulnerabilities].sort((left, right) =>
      right.dateAdded.localeCompare(left.dateAdded) || right.cveID.localeCompare(left.cveID));
    const selected = ordered.slice(offset, offset + limit);
    const nextOffset = offset + selected.length;
    return {
      documents: selected.map((record) => this.normalize(record)),
      cursor: JSON.stringify({ catalogVersion: feed.catalogVersion, offset: nextOffset }),
      complete: nextOffset >= ordered.length,
    };
  }

  private normalize(record: KevRecord): SourceDocument {
    return {
      externalId: record.cveID,
      title: record.vulnerabilityName,
      sourceUrl: `https://www.cisa.gov/known-exploited-vulnerabilities-catalog?search_api_fulltext=${record.cveID}`,
      pages: [{
        text: [
          `${record.cveID}: ${record.vulnerabilityName}`,
          `Vendor: ${record.vendorProject}. Product: ${record.product}.`,
          record.shortDescription,
          `Required action: ${record.requiredAction}`,
          `Added: ${record.dateAdded}. Due: ${record.dueDate}.`,
          `Known ransomware use: ${record.knownRansomwareCampaignUse ?? "Unknown"}.`,
        ].join("\n"),
      }],
    };
  }
}
