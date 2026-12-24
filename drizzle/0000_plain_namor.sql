CREATE TYPE "public"."diff_side" AS ENUM('RIGHT', 'LEFT');--> statement-breakpoint
CREATE TYPE "public"."finding_severity" AS ENUM('blocker', 'warning', 'suggestion');--> statement-breakpoint
CREATE TYPE "public"."finding_source" AS ENUM('issue_ac', 'kb_policy', 'code_quality', 'security', 'cross_repo');--> statement-breakpoint
CREATE TYPE "public"."finding_status" AS ENUM('open', 'resolved', 'withdrawn', 'overridden_by_admin');--> statement-breakpoint
CREATE TYPE "public"."git_provider" AS ENUM('github', 'gitlab', 'bitbucket');--> statement-breakpoint
CREATE TYPE "public"."kb_category" AS ENUM('prd', 'policy', 'architecture', 'convention', 'pricing', 'admin_note');--> statement-breakpoint
CREATE TYPE "public"."kb_scope" AS ENUM('org', 'repo', 'service');--> statement-breakpoint
CREATE TYPE "public"."kb_status" AS ENUM('draft', 'active', 'retired');--> statement-breakpoint
CREATE TYPE "public"."model_profile" AS ENUM('fast', 'deep');--> statement-breakpoint
CREATE TYPE "public"."notification_platform" AS ENUM('slack', 'telegram', 'google_chat');--> statement-breakpoint
CREATE TYPE "public"."review_decision" AS ENUM('approved', 'changes_requested', 'requires_verification', 'overridden');--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"repo_id" uuid,
	"pr_number" integer,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"doc_id" uuid NOT NULL,
	"chunk_index" integer NOT NULL,
	"heading_or_page" text DEFAULT '' NOT NULL,
	"content" text NOT NULL,
	"embedding" vector(1536)
);
--> statement-breakpoint
CREATE TABLE "kb_document_repos" (
	"doc_id" uuid NOT NULL,
	"repo_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" "kb_scope" DEFAULT 'org' NOT NULL,
	"repo_id" uuid,
	"title" text NOT NULL,
	"category" "kb_category" DEFAULT 'policy' NOT NULL,
	"status" "kb_status" DEFAULT 'active' NOT NULL,
	"supersedes_doc_id" uuid,
	"source_filename" text,
	"content_hash" text NOT NULL,
	"raw_content" text DEFAULT '' NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text DEFAULT 'admin' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid,
	"platform" "notification_platform" NOT NULL,
	"name" text NOT NULL,
	"config_enc" text NOT NULL,
	"events" text[] DEFAULT ARRAY['review.completed','blocker.detected','issue.missing']::text[] NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pr_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repo_id" uuid NOT NULL,
	"pr_number" integer NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"author" text DEFAULT '' NOT NULL,
	"pr_url" text DEFAULT '' NOT NULL,
	"target_branch" text NOT NULL,
	"head_sha" text NOT NULL,
	"last_reviewed_sha" text,
	"linked_issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"latest_decision" "review_decision" DEFAULT 'requires_verification' NOT NULL,
	"ci_state" text,
	"model_profile" "model_profile",
	"summary_md" text DEFAULT '' NOT NULL,
	"github_review_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repo_dependencies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_repo_id" uuid NOT NULL,
	"target_repo_id" uuid NOT NULL,
	"relationship" text NOT NULL,
	"contract_hint" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "git_provider" DEFAULT 'github' NOT NULL,
	"external_id" text DEFAULT '' NOT NULL,
	"full_name" text NOT NULL,
	"installation_id" text,
	"credentials_enc" text,
	"watched_branches" text[] DEFAULT ARRAY['dev']::text[] NOT NULL,
	"ignored_paths" text[] DEFAULT ARRAY['**/*.lock', '**/dist/**', '**/*.min.js']::text[] NOT NULL,
	"policy_instructions" text DEFAULT '' NOT NULL,
	"require_linked_issue" boolean DEFAULT true NOT NULL,
	"default_model_profile" "model_profile" DEFAULT 'fast' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pr_state_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"source" "finding_source" NOT NULL,
	"severity" "finding_severity" NOT NULL,
	"status" "finding_status" DEFAULT 'open' NOT NULL,
	"file_path" text,
	"line" integer,
	"side" "diff_side" DEFAULT 'RIGHT' NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"evidence" text DEFAULT '' NOT NULL,
	"suggested_fix" text,
	"external_thread_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_chunks" ADD CONSTRAINT "kb_chunks_doc_id_kb_documents_id_fk" FOREIGN KEY ("doc_id") REFERENCES "public"."kb_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_document_repos" ADD CONSTRAINT "kb_document_repos_doc_id_kb_documents_id_fk" FOREIGN KEY ("doc_id") REFERENCES "public"."kb_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_document_repos" ADD CONSTRAINT "kb_document_repos_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_documents" ADD CONSTRAINT "kb_documents_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_channels" ADD CONSTRAINT "notification_channels_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pr_states" ADD CONSTRAINT "pr_states_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_dependencies" ADD CONSTRAINT "repo_dependencies_source_repo_id_repos_id_fk" FOREIGN KEY ("source_repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repo_dependencies" ADD CONSTRAINT "repo_dependencies_target_repo_id_repos_id_fk" FOREIGN KEY ("target_repo_id") REFERENCES "public"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_findings" ADD CONSTRAINT "review_findings_pr_state_id_pr_states_id_fk" FOREIGN KEY ("pr_state_id") REFERENCES "public"."pr_states"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_action_idx" ON "audit_logs" USING btree ("action");--> statement-breakpoint
CREATE INDEX "kb_chunks_doc_idx" ON "kb_chunks" USING btree ("doc_id");--> statement-breakpoint
CREATE INDEX "kb_chunks_embedding_hnsw_idx" ON "kb_chunks" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "kb_document_repos_doc_repo_idx" ON "kb_document_repos" USING btree ("doc_id","repo_id");--> statement-breakpoint
CREATE INDEX "kb_document_repos_repo_idx" ON "kb_document_repos" USING btree ("repo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pr_states_repo_pr_idx" ON "pr_states" USING btree ("repo_id","pr_number");--> statement-breakpoint
CREATE UNIQUE INDEX "repo_deps_unique_idx" ON "repo_dependencies" USING btree ("source_repo_id","target_repo_id","relationship");--> statement-breakpoint
CREATE UNIQUE INDEX "repos_provider_full_name_idx" ON "repos" USING btree ("provider","full_name");--> statement-breakpoint
CREATE INDEX "review_findings_pr_state_idx" ON "review_findings" USING btree ("pr_state_id");--> statement-breakpoint
CREATE INDEX "review_findings_fingerprint_idx" ON "review_findings" USING btree ("pr_state_id","fingerprint");