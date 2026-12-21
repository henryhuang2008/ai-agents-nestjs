import { Criticality, Environment } from "@prisma/client";
import { type RemediationDraft } from "../llm/remediation-draft.schema";
import { type KnowledgeEvidence } from "../knowledge/rrf";
import { type AffectedPackage, type PublicEvidence } from "./public-intel";

export interface InventoryAsset {
  id: string;
  name: string;
  environment: Environment;
  criticality: Criticality;
  software: Array<{ name: string; version: string | null; ecosystem: string | null }>;
}

export interface AssetFinding {
  assetId: string;
  assetName: string;
  status: "CONFIRMED" | "POTENTIAL" | "UNAFFECTED" | "UNKNOWN";
  matchedSoftware: string[];
  reason: string;
  environment: Environment;
  criticality: Criticality;
}

export interface RiskAssessment {
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  cvss: number | null;
  epss: number | null;
  knownExploited: boolean;
  reasons: string[];
}

export function isFreshEvidence(item: PublicEvidence): boolean {
  const now = Date.now();
  const fetchedAt = Date.parse(item.fetchedAt);
  return item.status === "found" && Number.isFinite(fetchedAt)
    && fetchedAt <= now + 5 * 60_000
    && now - fetchedAt <= 48 * 60 * 60_000;
}

function normalizeName(name: string): string {
  return name.toLowerCase().split(/[/:]/).at(-1)?.replace(/_/g, "-") ?? name.toLowerCase();
}

function compareVersions(left: string, right: string): number | null {
  const parse = (value: string) => /^\d+(?:\.\d+)*$/.test(value)
    ? value.split(".").map(Number)
    : null;
  const a = parse(left);
  const b = parse(right);
  if (!a || !b) return null;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

function matchesRange(version: string, range: string | null): boolean | null {
  if (!range) return null;
  const comparisons = range.split(",").map((part) => part.trim());
  for (const comparison of comparisons) {
    const match = /^(>=|<=|>|<|=)\s*(\d+(?:\.\d+)*)$/.exec(comparison);
    if (!match) return null;
    const result = compareVersions(version, match[2]);
    if (result === null) return null;
    const valid = match[1] === ">=" ? result >= 0
      : match[1] === ">" ? result > 0
        : match[1] === "<=" ? result <= 0
          : match[1] === "<" ? result < 0 : result === 0;
    if (!valid) return false;
  }
  return true;
}

function matchesPackage(software: InventoryAsset["software"][number], affected: AffectedPackage): boolean {
  const installed = normalizeName(software.name);
  const packageName = normalizeName(affected.name);
  const nameMatches = installed === packageName || installed.startsWith(`${packageName}-`);
  const ecosystemMatches = !affected.ecosystem || !software.ecosystem
    || affected.ecosystem.toLowerCase() === software.ecosystem.toLowerCase();
  return nameMatches && ecosystemMatches;
}

export function assessAssets(assets: InventoryAsset[], evidence: PublicEvidence[]): AssetFinding[] {
  const packages = evidence.flatMap((item) => isFreshEvidence(item) ? item.packages ?? [] : []);
  return assets.map((asset) => {
    const matches = asset.software.flatMap((software) =>
      packages.filter((affected) => matchesPackage(software, affected))
        .map((affected) => ({ software, affected })));
    let status: AssetFinding["status"];
    let reason: string;
    if (!packages.length) {
      status = "UNKNOWN";
      reason = "No supported affected-package data was available";
    } else if (!matches.length) {
      status = "UNAFFECTED";
      reason = "No affected package matched the inventory";
    } else if (matches.some(({ software, affected }) =>
      software.version && matchesRange(software.version, affected.range) === true)) {
      status = "CONFIRMED";
      reason = "Installed version matches an affected range";
    } else if (matches.some(({ software, affected }) =>
      !software.version || matchesRange(software.version, affected.range) === null)) {
      status = "POTENTIAL";
      reason = "Matched software has an unknown version or unsupported range";
    } else {
      status = "UNAFFECTED";
      reason = "Installed versions are outside the affected ranges";
    }
    return {
      assetId: asset.id,
      assetName: asset.name,
      environment: asset.environment,
      criticality: asset.criticality,
      status,
      matchedSoftware: [...new Set(matches.map(({ software }) => software.name))],
      reason,
    };
  });
}

export function assessRisk(findings: AssetFinding[], evidence: PublicEvidence[]): RiskAssessment {
  const cvss = evidence.find((item) => item.source === "nvd" && isFreshEvidence(item))?.cvss ?? null;
  const epss = evidence.find((item) => item.source === "epss" && isFreshEvidence(item))?.epss ?? null;
  const knownExploited = evidence.some((item) => item.source === "cisa-kev" && isFreshEvidence(item) && item.knownExploited === true);
  const confirmed = findings.filter((item) => item.status === "CONFIRMED");
  const potential = findings.filter((item) => item.status === "POTENTIAL");
  const exposed = confirmed.some((item) => item.environment === "PRODUCTION"
    && ["HIGH", "CRITICAL"].includes(item.criticality));
  const reasons = [
    `${confirmed.length} confirmed and ${potential.length} potentially affected assets`,
    cvss === null ? "CVSS unavailable" : `CVSS ${cvss}`,
    epss === null ? "EPSS unavailable" : `EPSS ${epss}`,
    knownExploited ? "Listed in CISA KEV" : "Not listed in CISA KEV",
  ];
  let priority: RiskAssessment["priority"] = "LOW";
  if (confirmed.length || potential.length) {
    priority = "MEDIUM";
    if (knownExploited || (cvss !== null && cvss >= 9) || (epss !== null && epss >= 0.5)) {
      priority = "HIGH";
    }
    if (exposed && knownExploited && ((cvss !== null && cvss >= 9) || (epss !== null && epss >= 0.5))) {
      priority = "CRITICAL";
    }
  } else if (findings.some((item) => item.status === "UNKNOWN")) {
    priority = "MEDIUM";
  }
  return { priority, cvss, epss, knownExploited, reasons };
}

export function validateDraft(
  draft: RemediationDraft,
  cveId: string,
  risk: RiskAssessment,
  findings: AssetFinding[],
  publicEvidence: PublicEvidence[],
  knowledge: KnowledgeEvidence[],
): string[] {
  const errors: string[] = [];
  if (draft.cveId !== cveId) errors.push("Draft CVE does not match the investigation");
  if (draft.priority !== risk.priority) errors.push("Draft priority does not match deterministic risk");
  const affected = new Set(findings.filter((item) => ["CONFIRMED", "POTENTIAL"].includes(item.status))
    .map((item) => item.assetId));
  if (draft.affectedAssetIds.some((id) => !affected.has(id))) errors.push("Draft cites an unaffected or unknown asset");
  const evidenceIds = new Set([
    ...publicEvidence.filter(isFreshEvidence).map((item) => item.id),
    ...knowledge.map((item) => item.id),
  ]);
  if (!draft.citations.length || draft.citations.some((id) => !evidenceIds.has(id))) {
    errors.push("Draft citations are missing or invalid");
  }
  return errors;
}
