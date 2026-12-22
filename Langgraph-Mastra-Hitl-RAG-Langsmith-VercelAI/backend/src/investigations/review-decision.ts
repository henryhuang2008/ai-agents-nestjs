import { z } from "zod";

export const reviewDecisionSchema = z.object({
  action: z.enum(["APPROVE", "REVISE", "REJECT"]),
  proposalVersion: z.number().int().positive(),
  reviewerId: z.uuid(),
  comment: z.string().trim().min(1).max(2_000).optional(),
});

export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;
