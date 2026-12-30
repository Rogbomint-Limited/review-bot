import { z } from "zod";

export const createRepoSchema = z.object({
	provider: z.enum(["github", "gitlab", "bitbucket"]).default("github"),
	externalId: z.string().optional().default(""),
	fullName: z.string().min(3),
	installationId: z.string().nullable().optional(),
	token: z.string().optional(),
	watchedBranches: z.array(z.string()).default(["dev"]),
	ignoredPaths: z.array(z.string()).default(["**/*.lock", "**/dist/**", "**/*.min.js"]),
	policyInstructions: z.string().default(""),
	requireLinkedIssue: z.boolean().default(true),
	defaultModelProfile: z.enum(["fast", "deep"]).default("fast"),
	isActive: z.boolean().default(true),
});

export const patchRepoSchema = createRepoSchema.partial();

export const createDependencySchema = z.object({
	targetRepoId: z.string().uuid(),
	relationship: z.string().min(1),
	contractHint: z.string().default(""),
});

export type CreateRepoInput = z.infer<typeof createRepoSchema>;
export type PatchRepoInput = z.infer<typeof patchRepoSchema>;
export type CreateDependencyInput = z.infer<typeof createDependencySchema>;
