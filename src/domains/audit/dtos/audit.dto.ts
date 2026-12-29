import type { AuditLogRow } from "../schema.js";

export interface AuditLogListDto {
	items: AuditLogRow[];
	total: number;
	limit: number;
	offset: number;
}
