import {
	index,
	integer,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	vector,
} from "drizzle-orm/pg-core";
import { repos } from "../repos/schema.js";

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

export type KbDocumentRow = typeof kbDocuments.$inferSelect;
export type KbDocumentRepoRow = typeof kbDocumentRepos.$inferSelect;
export type KbChunkRow = typeof kbChunks.$inferSelect;
