import { jest } from "@jest/globals";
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

  it("generates validated structured output through the AI SDK", async () => {
    const request = jest.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { model: string; messages: unknown[] };
      expect(body.model).toBe("deepseek-flash");
      expect(body.messages.length).toBeGreaterThan(0);
      return new Response(JSON.stringify({
        id: "fixture", object: "chat.completion", created: 1, model: "deepseek-flash",
        choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(validDraft) }, finish_reason: "stop" }],
        usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 },
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    try {
      const adapter = new DeepSeekAdapter(options);
      await expect(adapter.generateDraft("Investigate the CVE")).resolves.toEqual(validDraft);
      expect(String(request.mock.calls[0][0])).toBe("https://example.com/chat/completions");
    } finally {
      request.mockRestore();
    }
  });
});
