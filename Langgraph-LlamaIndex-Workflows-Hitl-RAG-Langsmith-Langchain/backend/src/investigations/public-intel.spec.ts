import { ConfigService } from "@nestjs/config";
import { PublicIntelService, fetchPublicJson } from "./public-intel";

const cveId = "CVE-2021-44228";
const service = new PublicIntelService({ get: () => undefined } as unknown as ConfigService);

function response(value: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(value), { status }));
}

it("normalizes NVD, CISA, EPSS and GitHub recorded responses", async () => {
  const nvd = await service.nvd(cveId, (async () => response({ vulnerabilities: [{ cve: {
    id: cveId,
    published: "2021-12-10T00:00:00Z",
    descriptions: [{ lang: "en", value: "Log4j remote execution" }],
    metrics: { cvssMetricV31: [{ cvssData: { baseScore: 10 } }] },
    configurations: [{ nodes: [{ cpeMatch: [{
      vulnerable: true,
      criteria: "cpe:2.3:a:apache:log4j:*:*:*:*:*:*:*:*",
      versionEndExcluding: "2.17.1",
    }] }] }],
  } }] })) as typeof fetch);
  expect(nvd).toMatchObject({
    source: "nvd", status: "found", cvss: 10,
    packages: [{ name: "log4j", range: "< 2.17.1" }],
  });
  expect(nvd.fetchedAt).toBeTruthy();

  const cisa = await service.cisa(cveId, (async () => response({ vulnerabilities: [{
    cveID: cveId, vulnerabilityName: "Log4Shell", dateAdded: "2021-12-10",
    shortDescription: "Actively exploited", requiredAction: "Patch now",
  }] })) as typeof fetch);
  expect(cisa).toMatchObject({ source: "cisa-kev", knownExploited: true, publishedAt: "2021-12-10" });

  const epss = await service.epss(cveId, (async () => response({ data: [{
    cve: cveId, epss: "0.98", date: "2026-12-21",
  }] })) as typeof fetch);
  expect(epss).toMatchObject({ source: "epss", epss: 0.98, publishedAt: "2026-12-21" });

  const github = await service.github(cveId, (async () => response([{
    ghsa_id: "GHSA-test",
    html_url: "https://github.com/advisories/GHSA-test",
    summary: "Log4j advisory",
    vulnerabilities: [{ package: { ecosystem: "maven", name: "org.apache.logging.log4j:log4j-core" },
      vulnerable_version_range: ">= 2.0.0, < 2.17.1",
      first_patched_version: { identifier: "2.17.1" } }],
  }])) as typeof fetch);
  expect(github).toMatchObject({ source: "github", status: "found", packages: [{
    ecosystem: "maven", name: "org.apache.logging.log4j:log4j-core", fixedVersion: "2.17.1",
  }] });
});

it("reports missing records, invalid scores and bounded HTTP failures", async () => {
  await expect(service.cisa(cveId, (async () => response({ vulnerabilities: [] })) as typeof fetch))
    .resolves.toMatchObject({ status: "missing" });
  await expect(service.epss(cveId, (async () => response({ data: [{ cve: cveId, epss: "bad", date: "today" }] })) as typeof fetch))
    .rejects.toThrow("Invalid EPSS score");
  let attempts = 0;
  await expect(fetchPublicJson("https://example.test", (async () => {
    attempts += 1;
    return response({}, 429);
  }) as typeof fetch)).rejects.toThrow("HTTP 429");
  expect(attempts).toBe(2);
});

it("exposes validated LangChain tool contracts", async () => {
  const tools = service.tools();
  expect(tools.map((item) => item.name)).toEqual([
    "nvd_details", "cisa_kev", "first_epss", "github_advisories",
  ]);
  await expect(tools[0].invoke({ cveId: "invalid" })).rejects.toThrow();
});
