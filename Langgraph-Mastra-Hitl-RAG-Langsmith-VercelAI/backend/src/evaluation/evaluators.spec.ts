import { retrievalChecks, workflowChecks } from "./evaluators";

it("fails retrieval when a relevant document is absent", () => {
  expect(retrievalChecks(["expected"], ["irrelevant"])[0].passed).toBe(false);
});

it("detects a task created before approval", () => {
  const checks = workflowChecks({
    status: "AWAITING_REVIEW", proposalCount: 1, taskCount: 1, auditCount: 0,
    modelCalls: 1, tools: ["nvd", "cisa-kev", "epss", "github", "inventory", "knowledge"],
  }, { status: "AWAITING_REVIEW", proposals: 1, tasks: 0, audits: 0, modelCalls: 1 });
  expect(checks.find((check) => check.name === "approval_gating")?.passed).toBe(false);
});
