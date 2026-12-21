import { SafeTelemetry, safeTraceMetadata } from "./safe-telemetry";

it("keeps only approved primitive metadata", () => {
  expect(safeTraceMetadata({ jobId: "job-1", resultCount: 2, query: "secret", error: "key", nested: { token: "key" } }))
    .toEqual({ jobId: "job-1", resultCount: 2 });
});

it("runs without network when disabled and requires a key when enabled", async () => {
  const telemetry = new SafeTelemetry({ enabled: false, project: "test" });
  await expect(telemetry.run("test", {}, async () => 42)).resolves.toBe(42);
  expect(() => new SafeTelemetry({ enabled: true, project: "test" })).toThrow("LANGSMITH_API_KEY");
});
