export type { AuditLogRow } from "../schema.js";

export interface RecordAuditEventInput {
	actor: string;
	action: string;
	repoId?: string | null;
	prNumber?: number | null;
	details?: Record<string, unknown>;
}
