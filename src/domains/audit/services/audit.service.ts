import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../../db/index.js";
import type { AuditLogListDto } from "../dtos/audit.dto.js";
import { auditLogs, type AuditLogRow } from "../schema.js";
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

export async function listPublishedReviewLogs(repoIds: string[]): Promise<AuditLogRow[]> {
	const uniqueRepoIds = [...new Set(repoIds.filter(Boolean))];
	if (uniqueRepoIds.length === 0) return [];
	return db
		.select()
		.from(auditLogs)
		.where(and(eq(auditLogs.action, "review.published"), inArray(auditLogs.repoId, uniqueRepoIds)))
		.orderBy(desc(auditLogs.createdAt))
		.limit(1000);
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
