import { z } from "zod";

export const createWebhookSchema = z.object({
	repoId: z.string().uuid().nullable().optional(),
	platform: z.enum(["slack", "telegram", "google_chat"]),
	name: z.string().min(1),
	config: z.record(z.unknown()),
	events: z
		.array(z.string())
		.default([
			"review.completed",
			"blocker.detected",
			"issue.missing",
			"mention.replied",
			"review.overridden",
		]),
	isActive: z.boolean().default(true),
});

export const patchWebhookSchema = createWebhookSchema.partial();

export type CreateWebhookInput = z.infer<typeof createWebhookSchema>;
export type PatchWebhookInput = z.infer<typeof patchWebhookSchema>;
