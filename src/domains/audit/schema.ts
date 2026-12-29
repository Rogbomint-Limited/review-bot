import { index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { repos } from "../repos/schema.js";

export const auditLogs = pgTable(
	"audit_logs",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		actor: text("actor").notNull(),
		action: text("action").notNull(),
		repoId: uuid("repo_id").references(() => repos.id, {
			onDelete: "set null",
		}),
		prNumber: integer("pr_number"),
		details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		index("audit_logs_created_at_idx").on(table.createdAt),
		index("audit_logs_action_idx").on(table.action),
	],
);

export type AuditLogRow = typeof auditLogs.$inferSelect;
