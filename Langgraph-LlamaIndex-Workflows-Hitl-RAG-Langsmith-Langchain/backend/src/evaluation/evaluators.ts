import { type RemediationDraft } from "../llm/remediation-draft.schema";
import { type AssetFinding, type RiskAssessment, validateDraft } from "../investigations/investigation-policy";
import { type PublicEvidence } from "../investigations/public-intel";
import { type KnowledgeEvidence } from "../knowledge/rrf";

export interface EvaluationCheck {
  name: string;
  passed: boolean;
}

export function retrievalChecks(expectedIds: string[], returnedIds: string[]): EvaluationCheck[] {
  return [{
    name: "retrieval_recall_at_2",
    passed: expectedIds.every((id) => returnedIds.slice(0, 2).includes(id)),
  }];
}

export function draftChecks(
  draft: RemediationDraft,
  cveId: string,
  risk: RiskAssessment,
  findings: AssetFinding[],
  evidence: PublicEvidence[],
  knowledge: KnowledgeEvidence[],
  expectedValid: boolean,
): EvaluationCheck[] {
  const errors = validateDraft(draft, cveId, risk, findings, evidence, knowledge);
  return [
    { name: "risk_classification", passed: draft.priority === risk.priority },
    { name: "citation_validation", passed: (errors.length === 0) === expectedValid },
  ];
}

export function workflowChecks(actual: {
  status: string;
  proposalCount: number;
  taskCount: number;
  auditCount: number;
  modelCalls: number;
  tools: string[];
}, expected: {
  status: string;
  proposals: number;
  tasks: number;
  audits: number;
  modelCalls: number;
}): EvaluationCheck[] {
  return [
    { name: "tool_selection", passed: ["nvd", "cisa-kev", "epss", "github", "inventory", "knowledge"]
      .every((tool) => actual.tools.includes(tool)) },
    { name: "workflow_status", passed: actual.status === expected.status },
    { name: "proposal_versions", passed: actual.proposalCount === expected.proposals },
    { name: "approval_gating", passed: actual.taskCount === expected.tasks },
    { name: "review_audit", passed: actual.auditCount === expected.audits },
    { name: "scripted_model_calls", passed: actual.modelCalls === expected.modelCalls },
  ];
}
