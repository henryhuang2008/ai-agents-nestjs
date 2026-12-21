import { CisaLoader } from "./cisa.loader";
import { NvdLoader } from "./nvd.loader";

function response(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200 });
}

describe("public source loaders", () => {
  it("pages NVD results and preserves English descriptions", async () => {
    const requested: URL[] = [];
    const request = (async (input: URL | RequestInfo) => {
      const url = new URL(String(input));
      requested.push(url);
      const startIndex = Number(url.searchParams.get("startIndex"));
      return response({
        totalResults: 2,
        startIndex,
        vulnerabilities: [{
          cve: {
            id: startIndex ? "CVE-2021-44229" : "CVE-2021-44228",
            descriptions: [
              { lang: "es", value: "Spanish" },
              { lang: "en", value: "English description" },
            ],
          },
        }],
      });
    }) as typeof fetch;
    const loader = new NvdLoader();
    const first = await loader.load(null, 1, request);
    const second = await loader.load(first.cursor, 1, request);
    expect(first.complete).toBe(false);
    expect(second.complete).toBe(true);
    expect(first.documents[0].pages[0].text).toContain("English description");
    expect(requested.map((url) => url.searchParams.get("startIndex"))).toEqual(["0", "1"]);
  });

  it("resumes CISA pagination within a catalog version", async () => {
    const records = ["CVE-2024-0001", "CVE-2025-0002", "CVE-2026-0003"].map(
      (cveID, index) => ({
        cveID,
        vendorProject: "Vendor",
        product: "Product",
        vulnerabilityName: "Known exploited vulnerability",
        dateAdded: `2026-01-0${index + 1}`,
        shortDescription: "Description",
        requiredAction: "Patch",
        dueDate: "2026-02-01",
      }),
    );
    const request = (async () => response({
      catalogVersion: "2026.01.03",
      vulnerabilities: records,
    })) as typeof fetch;
    const loader = new CisaLoader();
    const first = await loader.load(null, 2, request);
    const second = await loader.load(first.cursor, 2, request);
    expect(first.documents.map((document) => document.externalId))
      .toEqual(["CVE-2026-0003", "CVE-2025-0002"]);
    expect(second.documents.map((document) => document.externalId))
      .toEqual(["CVE-2024-0001"]);
    expect(second.complete).toBe(true);
  });
});
