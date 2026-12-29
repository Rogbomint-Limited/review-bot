import {
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import { modelProfileEnum, repos } from "../domains/repos/schema.js";

export {
	gitProviderEnum,
	modelProfileEnum,
	repoDependencies,
	repos,
	type RepoDependencyRow,
	type RepoRow,
} from "../domains/repos/schema.js";
export {
	kbCategoryEnum,
	kbChunks,
	kbDocumentRepos,
	kbDocuments,
	kbScopeEnum,
	kbStatusEnum,
	type KbChunkRow,
	type KbDocumentRepoRow,
	type KbDocumentRow,
} from "../domains/knowledge-base/schema.js";
export {
	notificationChannels,
	notificationPlatformEnum,
	type NotificationChannelRow,
} from "../domains/notifications/schema.js";
export { auditLogs, type AuditLogRow } from "../domains/audit/schema.js";

export const reviewDecisionEnum = pgEnum("review_decision", [
	"approved",
	"changes_requested",
	"requires_verification",
	"overridden",
]);
export const findingSourceEnum = pgEnum("finding_source", [
	"issue_ac",
	"kb_policy",
	"code_quality",
	"security",
	"cross_repo",
]);
export const findingSeverityEnum = pgEnum("finding_severity", ["blocker", "warning", "suggestion"]);
export const findingStatusEnum = pgEnum("finding_status", [
	"open",
	"resolved",
	"withdrawn",
	"overridden_by_admin",
]);
export const diffSideEnum = pgEnum("diff_side", ["RIGHT", "LEFT"]);

export interface StoredLinkedIssue {
	id: string;
	repoFullName: string;
	number: number;
	title: string;
	url: string;
	acceptance_criteria: string[];
	scope_exclusions: string[];
}

export const prStates = pgTable(
	"pr_states",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		repoId: uuid("repo_id")
			.notNull()
			.references(() => repos.id, { onDelete: "cascade" }),
		prNumber: integer("pr_number").notNull(),
		title: text("title").notNull().default(""),
		author: text("author").notNull().default(""),
		prUrl: text("pr_url").notNull().default(""),
		targetBranch: text("target_branch").notNull(),
		headSha: text("head_sha").notNull(),
		lastReviewedSha: text("last_reviewed_sha"),
		linkedIssues: jsonb("linked_issues").$type<StoredLinkedIssue[]>().notNull().default([]),
		latestDecision: reviewDecisionEnum("latest_decision")
			.notNull()
			.default("requires_verification"),
		ciState: text("ci_state"),
		modelProfile: modelProfileEnum("model_profile"),
		summaryMd: text("summary_md").notNull().default(""),
		githubReviewId: text("github_review_id"),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [uniqueIndex("pr_states_repo_pr_idx").on(table.repoId, table.prNumber)],
);

export const reviewFindings = pgTable(
	"review_findings",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		prStateId: uuid("pr_state_id")
			.notNull()
			.references(() => prStates.id, { onDelete: "cascade" }),
		fingerprint: text("fingerprint").notNull(),
		source: findingSourceEnum("source").notNull(),
		severity: findingSeverityEnum("severity").notNull(),
		status: findingStatusEnum("status").notNull().default("open"),
		filePath: text("file_path"),
		line: integer("line"),
		side: diffSideEnum("side").notNull().default("RIGHT"),
		title: text("title").notNull(),
		description: text("description").notNull().default(""),
		evidence: text("evidence").notNull().default(""),
		suggestedFix: text("suggested_fix"),
		externalThreadId: text("external_thread_id"),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		index("review_findings_pr_state_idx").on(table.prStateId),
		index("review_findings_fingerprint_idx").on(table.prStateId, table.fingerprint),
	],
);

export type PrStateRow = typeof prStates.$inferSelect;
export type ReviewFindingRow = typeof reviewFindings.$inferSelect;
