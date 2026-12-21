import { Criticality, Environment } from "@prisma/client";
import { assessAssets, assessRisk, isFreshEvidence, validateDraft, type InventoryAsset } from "./investigation-policy";
import { type PublicEvidence } from "./public-intel";

const evidence: PublicEvidence[] = [
  {
    id: "nvd:fixture", source: "nvd", url: "https://nvd.test", fetchedAt: new Date().toISOString(),
    publishedAt: "2021-12-10", status: "found", cvss: 10,
    packages: [{ name: "log4j-core", ecosystem: "maven", range: ">= 2.0.0, < 2.17.1", fixedVersion: "2.17.1" }],
  },
  {
    id: "cisa:fixture", source: "cisa-kev", url: "https://cisa.test", fetchedAt: new Date().toISOString(),
    publishedAt: "2021-12-10", status: "found", knownExploited: true,
  },
  {
    id: "epss:fixture", source: "epss", url: "https://epss.test", fetchedAt: new Date().toISOString(),
    publishedAt: "2026-12-21", status: "found", epss: 0.95,
  },
];

const assets: InventoryAsset[] = [
  { id: "confirmed", name: "prod", environment: Environment.PRODUCTION, criticality: Criticality.CRITICAL,
    software: [{ name: "log4j-core", version: "2.14.1", ecosystem: "maven" }] },
  { id: "potential", name: "unknown-version", environment: Environment.PRODUCTION, criticality: Criticality.HIGH,
    software: [{ name: "log4j-core", version: null, ecosystem: "maven" }] },
  { id: "patched", name: "patched", environment: Environment.DEVELOPMENT, criticality: Criticality.LOW,
    software: [{ name: "log4j-core", version: "2.17.1", ecosystem: "maven" }] },
  { id: "unrelated", name: "web", environment: Environment.PRODUCTION, criticality: Criticality.MEDIUM,
    software: [{ name: "express", version: "4.18.0", ecosystem: "npm" }] },
];

it("classifies confirmed, potential and unaffected inventory with version ranges", () => {
  const findings = assessAssets(assets, evidence);
  expect(findings.map((item) => item.status)).toEqual([
    "CONFIRMED", "POTENTIAL", "UNAFFECTED", "UNAFFECTED",
  ]);
  expect(assessAssets(assets, []).map((item) => item.status)).toEqual([
    "UNKNOWN", "UNKNOWN", "UNKNOWN", "UNKNOWN",
  ]);
  expect(assessRisk(findings, evidence).priority).toBe("CRITICAL");
  expect(assessRisk(findings, evidence.filter((item) => item.source !== "cisa-kev")).priority).toBe("HIGH");
  expect(assessRisk(findings.slice(2), evidence).priority).toBe("LOW");
});

it("rejects invented citations, unaffected assets and priority downgrades", () => {
  const findings = assessAssets(assets, evidence);
  const risk = assessRisk(findings, evidence);
  const draft = {
    cveId: "CVE-2021-44228",
    summary: "Patch affected assets",
    priority: "CRITICAL" as const,
    affectedAssetIds: ["confirmed"],
    actions: ["Upgrade log4j-core"],
    citations: ["nvd:fixture"],
  };
  expect(validateDraft(draft, draft.cveId, risk, findings, evidence, [])).toEqual([]);
  expect(validateDraft({ ...draft, priority: "LOW", affectedAssetIds: ["patched"], citations: ["invented"] },
    draft.cveId, risk, findings, evidence, [])).toHaveLength(3);
});

it("treats stale intelligence as unknown and rejects its citations", () => {
  const stale = evidence.map((item) => ({ ...item, fetchedAt: "2020-01-01T00:00:00Z" }));
  expect(isFreshEvidence(stale[0])).toBe(false);
  expect(assessAssets(assets, stale).every((item) => item.status === "UNKNOWN")).toBe(true);
  expect(assessRisk(assessAssets(assets, stale), stale).priority).toBe("MEDIUM");
  expect(validateDraft({
    cveId: "CVE-2021-44228", summary: "Review", priority: "MEDIUM",
    affectedAssetIds: [], actions: ["Review"], citations: ["nvd:fixture"],
  }, "CVE-2021-44228", assessRisk(assessAssets(assets, stale), stale),
  assessAssets(assets, stale), stale, [])).toContain("Draft citations are missing or invalid");
});
