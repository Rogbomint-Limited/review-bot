import { z } from "zod";

export const findingSchema = z.object({
	fingerprint: z.string().min(1),
	source: z.enum(["issue_ac", "kb_policy", "code_quality", "security", "cross_repo"]),
	severity: z.enum(["blocker", "warning", "suggestion"]),
	file_path: z.string().nullable().default(null),
	line: z.number().int().positive().nullable().default(null),
	side: z.enum(["RIGHT", "LEFT"]).default("RIGHT"),
	title: z.string().min(1),
	description: z.string().default(""),
	evidence: z.string().default(""),
	suggested_fix: z.string().nullable().optional(),
});

export const reviewOutputSchema = z.object({
	verdict: z.enum(["approved", "changes_requested", "requires_verification"]),
	summary_md: z.string(),
	implemented_correctly: z.array(z.string()).default([]),
	findings: z.array(findingSchema).default([]),
	resolved_finding_ids: z.array(z.string()).default([]),
	cross_repo_notes: z.array(z.string()).default([]),
});

export const verifierOutputSchema = z.object({
	decisions: z.array(
		z.object({
			fingerprint: z.string(),
			action: z.enum(["keep", "downgrade", "drop"]),
			new_severity: z.enum(["blocker", "warning", "suggestion"]),
			reason: z.string(),
		}),
	),
});

export const mentionResponseSchema = z.object({
	reply_md: z.string().min(1),
	status_updates: z
		.array(
			z.object({
				finding_id: z.string(),
				new_status: z.enum(["resolved", "withdrawn", "open"]),
				reason: z.string(),
			}),
		)
		.default([]),
});

export const overrideSchema = z.object({
	decision: z
		.enum(["approved", "changes_requested", "requires_verification", "overridden"])
		.optional(),
	findingId: z.string().uuid().optional(),
	findingStatus: z.enum(["open", "resolved", "withdrawn", "overridden_by_admin"]).optional(),
	reason: z.string().min(1).default("Admin override"),
});

export type ReviewFindingDraft = z.infer<typeof findingSchema>;
export type ReviewOutput = z.infer<typeof reviewOutputSchema>;
export interface VerifiedFinding extends ReviewFindingDraft {
	inlineValid: boolean;
}
export type OverrideInput = z.infer<typeof overrideSchema>;
