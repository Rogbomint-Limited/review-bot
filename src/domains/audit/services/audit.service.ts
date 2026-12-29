import { desc, eq, sql } from "drizzle-orm";
import { db } from "../../../db/index.js";
import type { AuditLogListDto } from "../dtos/audit.dto.js";
import { auditLogs } from "../schema.js";
import type { RecordAuditEventInput } from "../types/audit.types.js";
import type { ListAuditQuery } from "../validators/audit.validator.js";

export async function recordAuditEvent(input: RecordAuditEventInput): Promise<void> {
	await db.insert(auditLogs).values({
		actor: input.actor,
		action: input.action,
		repoId: input.repoId ?? null,
		prNumber: input.prNumber ?? null,
		details: input.details ?? {},
	});
}

export async function listAuditLogs(query: ListAuditQuery): Promise<AuditLogListDto> {
	const whereClause = query.action ? eq(auditLogs.action, query.action) : undefined;
	const [items, countRows] = await Promise.all([
		db
			.select()
			.from(auditLogs)
			.where(whereClause)
			.orderBy(desc(auditLogs.createdAt))
			.limit(query.limit)
			.offset(query.offset),
		db
			.select({ total: sql<number>`count(*)::int` })
			.from(auditLogs)
			.where(whereClause),
	]);

	return {
		items,
		total: countRows[0]?.total ?? 0,
		limit: query.limit,
		offset: query.offset,
	};
}
