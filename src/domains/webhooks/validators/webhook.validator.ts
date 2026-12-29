import { z } from "zod";

export const githubWebhookPayloadSchema = z
	.object({
		action: z.string().optional(),
		repository: z
			.object({
				full_name: z.string().optional(),
			})
			.optional(),
	})
	.passthrough();

export type GithubWebhookPayload = z.infer<typeof githubWebhookPayloadSchema>;
