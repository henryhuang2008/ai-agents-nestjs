import { z } from "zod";

export const remediationDraftSchema = z.object({
  cveId: z.string().regex(/^CVE-\d{4}-\d{4,}$/),
  summary: z.string().min(1),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  affectedAssetIds: z.array(z.string()),
  actions: z.array(z.string().min(1)).min(1),
  citations: z.array(z.string()),
});

export type RemediationDraft = z.infer<typeof remediationDraftSchema>;
