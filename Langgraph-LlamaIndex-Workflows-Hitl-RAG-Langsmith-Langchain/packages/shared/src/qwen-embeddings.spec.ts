import { QwenEmbeddings, type EmbeddingClient } from "./qwen-embeddings";

describe("QwenEmbeddings", () => {
  const batches: number[] = [];
  const client: EmbeddingClient = {
    async embedDocuments(texts) {
      batches.push(texts.length);
      return texts.map(() => [0.25, 0.75]);
    },
    async embedQuery() {
      return [0.25, 0.75];
    },
  };
  const embeddings = new QwenEmbeddings({
    apiKey: "unused",
    baseUrl: "https://example.com",
    model: "text-embedding-v4",
    dimensions: 2,
  }, client);

  it("batches at the provider limit and validates query vectors", async () => {
    expect(await embeddings.embedDocuments(Array(11).fill("document"))).toHaveLength(11);
    expect(batches).toEqual([10, 1]);
    expect(await embeddings.embedQuery("query")).toEqual([0.25, 0.75]);
  });

  it("rejects missing and invalid vectors", async () => {
    const invalid = new QwenEmbeddings({
      apiKey: "unused",
      baseUrl: "https://example.com",
      model: "text-embedding-v4",
      dimensions: 2,
    }, {
      embedDocuments: async () => [[Number.NaN, 0]],
      embedQuery: async () => [1],
    });
    await expect(invalid.embedDocuments(["document"])).rejects.toThrow("invalid embedding");
    await expect(invalid.embedQuery("query")).rejects.toThrow("invalid embedding");
    await expect(embeddings.embedQuery(" ")).rejects.toThrow("nonempty");
  });

  it("maps provider failures", async () => {
    const unavailable = new QwenEmbeddings({
      apiKey: "unused",
      baseUrl: "https://example.com",
      model: "text-embedding-v4",
      dimensions: 2,
    }, {
      embedDocuments: async () => { throw new Error("provider detail"); },
      embedQuery: async () => { throw new Error("provider detail"); },
    });
    await expect(unavailable.embedDocuments(["document"]))
      .rejects.toThrow("Bailian embedding request failed");
    await expect(unavailable.embedQuery("query"))
      .rejects.toThrow("Bailian embedding request failed");
  });
});
