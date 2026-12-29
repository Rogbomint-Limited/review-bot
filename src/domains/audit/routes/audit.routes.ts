import type { FastifyInstance } from "fastify";
import { listAuditLogs } from "../services/audit.service.js";
import { listAuditQuerySchema } from "../validators/audit.validator.js";

export async function registerAuditRoutes(instance: FastifyInstance): Promise<void> {
	instance.get("/admin/api/audit", async (request) => {
		const query = listAuditQuerySchema.parse(request.query ?? {});
		return listAuditLogs(query);
	});
}
