import { sql } from "drizzle-orm";
import {
	boolean,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

export const gitProviderEnum = pgEnum("git_provider", ["github", "gitlab", "bitbucket"]);
export const modelProfileEnum = pgEnum("model_profile", ["fast", "deep"]);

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

export type RepoRow = typeof repos.$inferSelect;
export type RepoDependencyRow = typeof repoDependencies.$inferSelect;
