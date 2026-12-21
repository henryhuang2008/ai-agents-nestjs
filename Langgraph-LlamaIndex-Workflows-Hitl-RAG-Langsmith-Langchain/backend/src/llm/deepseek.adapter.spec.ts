import { DeepSeekAdapter } from "./deepseek.adapter";

const options = {
  apiKey: "unused",
  baseUrl: "https://example.com",
  model: "deepseek-flash",
};

const validDraft = {
  cveId: "CVE-2021-44228",
  summary: "A production dependency needs an update.",
  priority: "HIGH",
  affectedAssetIds: ["asset-1"],
  actions: ["Upgrade log4j-core"],
  citations: ["nvd-1"],
};

describe("DeepSeekAdapter", () => {
  it("parses structured model output", async () => {
    const adapter = new DeepSeekAdapter(options, {
      invoke: async () => validDraft,
    });
    await expect(adapter.generateDraft("Investigate the CVE")).resolves.toEqual(validDraft);
  });

  it("rejects invalid output and maps provider errors", async () => {
    const invalid = new DeepSeekAdapter(options, {
      invoke: async () => ({ ...validDraft, actions: [] }),
    });
    await expect(invalid.generateDraft("Investigate")).rejects.toThrow();

    const unavailable = new DeepSeekAdapter(options, {
      invoke: async () => { throw new Error("provider detail"); },
    });
    await expect(unavailable.generateDraft("Investigate")).rejects.toThrow("DeepSeek request failed");
  });
});
