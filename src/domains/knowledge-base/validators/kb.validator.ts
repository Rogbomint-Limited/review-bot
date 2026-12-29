import { z } from "zod";

export const kbScopeSchema = z.enum(["org", "repo", "service"]);
export const kbCategorySchema = z.enum([
	"prd",
	"policy",
	"architecture",
	"convention",
	"pricing",
	"admin_note",
]);
export const kbStatusSchema = z.enum(["draft", "active", "retired"]);

export const createKbJsonSchema = z.object({
	title: z.string().min(1),
	scope: kbScopeSchema.default("org"),
	repoId: z.string().uuid().nullable().optional(),
	repoIds: z.array(z.string().uuid()).optional(),
	category: kbCategorySchema.default("policy"),
	status: kbStatusSchema.default("active"),
	supersedesDocId: z.string().uuid().nullable().optional(),
	sourceFilename: z.string().optional(),
	content: z.string().min(1),
});

export const patchKbSchema = z.object({
	title: z.string().min(1).optional(),
	scope: kbScopeSchema.optional(),
	repoId: z.string().uuid().nullable().optional(),
	repoIds: z.array(z.string().uuid()).optional(),
	status: kbStatusSchema.optional(),
	category: kbCategorySchema.optional(),
	supersedesDocId: z.string().uuid().nullable().optional(),
});

export type CreateKbInput = z.infer<typeof createKbJsonSchema>;
export type PatchKbInput = z.infer<typeof patchKbSchema>;

export function parseMultipartRepoIds(raw: string): string[] {
	const val = raw.trim();
	if (!val) return [];
	try {
		const parsed = JSON.parse(val);
		if (Array.isArray(parsed)) {
			return parsed
				.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
				.map((item) => item.trim());
		}
		return [val];
	} catch {
		return val
			.split(",")
			.map((item) => item.trim())
			.filter(Boolean);
	}
}
