import { sql } from "drizzle-orm";
import {
	boolean,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	vector,
} from "drizzle-orm/pg-core";

export const gitProviderEnum = pgEnum("git_provider", ["github", "gitlab", "bitbucket"]);
export const modelProfileEnum = pgEnum("model_profile", ["fast", "deep"]);
export const kbScopeEnum = pgEnum("kb_scope", ["org", "repo", "service"]);
export const kbCategoryEnum = pgEnum("kb_category", [
	"prd",
	"policy",
	"architecture",
	"convention",
	"pricing",
	"admin_note",
]);
export const kbStatusEnum = pgEnum("kb_status", ["draft", "active", "retired"]);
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
export const notificationPlatformEnum = pgEnum("notification_platform", [
	"slack",
	"telegram",
	"google_chat",
]);

export interface StoredLinkedIssue {
	id: string;
	repoFullName: string;
	number: number;
	title: string;
	url: string;
	acceptance_criteria: string[];
	scope_exclusions: string[];
}

export const repos = pgTable(
	"repos",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		provider: gitProviderEnum("provider").notNull().default("github"),
		externalId: text("external_id").notNull().default(""),
		fullName: text("full_name").notNull(),
		installationId: text("installation_id"),
		credentialsEnc: text("credentials_enc"),
		watchedBranches: text("watched_branches")
			.array()
			.notNull()
			.default(sql`ARRAY['dev']::text[]`),
		ignoredPaths: text("ignored_paths")
			.array()
			.notNull()
			.default(sql`ARRAY['**/*.lock', '**/dist/**', '**/*.min.js']::text[]`),
		policyInstructions: text("policy_instructions").notNull().default(""),
		requireLinkedIssue: boolean("require_linked_issue").notNull().default(true),
		defaultModelProfile: modelProfileEnum("default_model_profile").notNull().default("fast"),
		isActive: boolean("is_active").notNull().default(true),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [uniqueIndex("repos_provider_full_name_idx").on(table.provider, table.fullName)],
);

export const repoDependencies = pgTable(
	"repo_dependencies",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		sourceRepoId: uuid("source_repo_id")
			.notNull()
			.references(() => repos.id, { onDelete: "cascade" }),
		targetRepoId: uuid("target_repo_id")
			.notNull()
			.references(() => repos.id, { onDelete: "cascade" }),
		relationship: text("relationship").notNull(),
		contractHint: text("contract_hint").notNull().default(""),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("repo_deps_unique_idx").on(
			table.sourceRepoId,
			table.targetRepoId,
			table.relationship,
		),
	],
);

export const kbDocuments = pgTable("kb_documents", {
	id: uuid("id").defaultRandom().primaryKey(),
	scope: kbScopeEnum("scope").notNull().default("org"),
	repoId: uuid("repo_id").references(() => repos.id, { onDelete: "set null" }),
	title: text("title").notNull(),
	category: kbCategoryEnum("category").notNull().default("policy"),
	status: kbStatusEnum("status").notNull().default("active"),
	supersedesDocId: uuid("supersedes_doc_id"),
	sourceFilename: text("source_filename"),
	contentHash: text("content_hash").notNull(),
	rawContent: text("raw_content").notNull().default(""),
	effectiveFrom: timestamp("effective_from", { withTimezone: true }).defaultNow().notNull(),
	createdBy: text("created_by").notNull().default("admin"),
	createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const kbDocumentRepos = pgTable(
	"kb_document_repos",
	{
		docId: uuid("doc_id")
			.notNull()
			.references(() => kbDocuments.id, { onDelete: "cascade" }),
		repoId: uuid("repo_id")
			.notNull()
			.references(() => repos.id, { onDelete: "cascade" }),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("kb_document_repos_doc_repo_idx").on(table.docId, table.repoId),
		index("kb_document_repos_repo_idx").on(table.repoId),
	],
);

export const kbChunks = pgTable(
	"kb_chunks",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		docId: uuid("doc_id")
			.notNull()
			.references(() => kbDocuments.id, { onDelete: "cascade" }),
		chunkIndex: integer("chunk_index").notNull(),
		headingOrPage: text("heading_or_page").notNull().default(""),
		content: text("content").notNull(),
		embedding: vector("embedding", { dimensions: 1536 }),
	},
	(table) => [
		index("kb_chunks_doc_idx").on(table.docId),
		index("kb_chunks_embedding_hnsw_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
	],
);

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

export const notificationChannels = pgTable("notification_channels", {
	id: uuid("id").defaultRandom().primaryKey(),
	repoId: uuid("repo_id").references(() => repos.id, { onDelete: "cascade" }),
	platform: notificationPlatformEnum("platform").notNull(),
	name: text("name").notNull(),
	configEnc: text("config_enc").notNull(),
	events: text("events")
		.array()
		.notNull()
		.default(sql`ARRAY['review.completed','blocker.detected','issue.missing']::text[]`),
	isActive: boolean("is_active").notNull().default(true),
	createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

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

export type RepoRow = typeof repos.$inferSelect;
export type RepoDependencyRow = typeof repoDependencies.$inferSelect;
export type KbDocumentRow = typeof kbDocuments.$inferSelect;
export type KbDocumentRepoRow = typeof kbDocumentRepos.$inferSelect;
export type KbChunkRow = typeof kbChunks.$inferSelect;
export type PrStateRow = typeof prStates.$inferSelect;
export type ReviewFindingRow = typeof reviewFindings.$inferSelect;
export type NotificationChannelRow = typeof notificationChannels.$inferSelect;
export type AuditLogRow = typeof auditLogs.$inferSelect;
