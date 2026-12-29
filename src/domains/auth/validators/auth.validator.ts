import { z } from "zod";

export const githubCallbackQuerySchema = z.object({
	code: z.string().min(1).optional(),
	state: z.string().min(1).optional(),
});

export type GithubCallbackQuery = z.infer<typeof githubCallbackQuerySchema>;
