import { z } from "zod";

export const listAuditQuerySchema = z.object({
	limit: z.coerce.number().int().min(1).max(200).default(50),
	offset: z.coerce.number().int().min(0).default(0),
	action: z.string().trim().optional(),
});

export type ListAuditQuery = z.infer<typeof listAuditQuerySchema>;
