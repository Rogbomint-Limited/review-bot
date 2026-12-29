# Context-Aware PR Review Bot — Agent Build Blueprint

> **Goal:** Build a self-hosted, team-deployed (non-SaaS) AI Pull Request Review Bot that connects to GitHub first (with clean adapters for GitLab/Bitbucket later), monitors configured branches (e.g., `dev`), verifies PR implementations against linked issues and versioned admin-managed knowledge base documents, participates in `@bot` PR discussions, tracks review continuity across commits, and sends webhook notifications to **Slack**, **Telegram**, and **Google Chat**.
>
> **Design Philosophy:** Keep the deployment simple (one backend service + one worker + PostgreSQL w/ `pgvector` + minimal admin UI), **no SaaS multi-tenant bloat**, and **steal the high-precision review harness** (`rule_gate` -> `bundler` -> `grounder` -> `verifier`) so review quality rivals specialized code-review agents while beating them on business-requirement grounding.

## 1. Non-Goals & Hard Guardrails

* **Never auto-merge PRs.** Human reviewers retain final merge authority.

* **No SaaS billing/tenant isolation.** Target internal engineering teams with simple admin auth (OIDC or hashed admin credentials + encrypted repo tokens).

* **Do not dump raw, giant PR diffs into one prompt.** Always filter, bundle, and verify line numbers deterministically.

* **Do not mix retired KB documents with active ones.** Only `status = 'active'` docs are eligible for retrieval by default.

* **Never repeat resolved findings.** Persist `last_reviewed_sha` and finding state transitions across commits.

## 2. Architecture Overview

### Components

1. **API & Webhook Service:** Exposes `/webhooks/:provider`, `/admin/api/*`, `/admin/*` (UI), and `/health`. Verifies webhook signatures, checks branch filters, deduplicates deliveries, and enqueues jobs.

2. **Background Worker:** Consumes queued jobs for PR reviews, `@bot` mentions, KB document ingestion/embedding, and outbound notifications.

3. **PostgreSQL + `pgvector`:** Single source of truth for repos, branch rules, versioned KB docs + embeddings, PR review continuity state, notification webhooks, and audit logs.

4. **Admin Web UI:** Minimal CRUD + operations dashboard (repos, watched branches, KB upload/version/retire, dependency map, webhook URLs, manual re-review, verdict override, audit log).

5. **Queue:** Redis + BullMQ (TypeScript stack) **or** Postgres-backed queue / Redis + `arq` (FastAPI stack).

### Recommended Stack (Pick One — Default: TypeScript)

* **Backend & Worker:** TypeScript, Node 20+, Fastify, BullMQ + Redis, Drizzle ORM (or Prisma), Zod for strict JSON schemas.

* **Database:** PostgreSQL 16 with `pgvector` extension.

* **Admin UI:** Lightweight Next.js / React + Tailwind (or server-rendered dashboard inside Fastify if minimizing repos).

* **Alternative Python Stack:** FastAPI + SQLAlchemy + `pgvector` + `arq`/Redis + Pydantic v2.

### Suggested Directory Layout

```
src/
  config/            # env validation, encrypted secret helper, model router config
  db/                # schema, migrations, pgvector queries
  webhooks/          # /webhooks/github (future: /gitlab, /bitbucket), HMAC verification
  providers/         # GitProvider interface + GitHubAppAdapter (future: GitLabAdapter)
  issues/            # IssueProvider interface + GitHubIssuesAdapter (future: Jira/Linear)
  kb/                # doc parser (PDF/DOCX/MD/TXT), chunker, embedder, active/retired lifecycle
  review/            # THE HARNESS & ORCHESTRATOR
    rule_gate.ts     # deterministic path ignores, draft skip, branch/file rules
    bundler.ts       # group related changed files into compact review bundles
    grounder.ts      # issue ACs, active KB chunks, cross-repo hints, prior open findings
    reviewer.ts      # tiered LLM call (fast vs deep) returning structured JSON
    verifier.ts      # hunk-line validation + second-pass blocker evidence check
    state.ts         # delta diff + finding lifecycle (new/open/resolved/withdrawn)
    mention.ts       # @bot thread reply handler
  notify/            # Slack, Telegram, Google Chat webhook formatters + retry sender
  llm/               # LlmPort (OpenAI-compatible / Anthropic) + tiered router + prompt cache
  admin/             # auth middleware, REST endpoints, audit logger
  worker/            # BullMQ processors (review_pr, handle_mention, ingest_kb, send_webhook)

```

## 3. Database Schema (PostgreSQL + `pgvector`)

Create migrations for the following core tables:

1. **`repos`**

   * `id` (UUID PK)

   * `provider` (`'github' | 'gitlab' | 'bitbucket'`)

   * `external_id` (text)

   * `full_name` (text, unique with `provider`, e.g. `org/service-a`)

   * `installation_id` (text, nullable for PAT-based providers)

   * `credentials_enc` (text, encrypted JSON/token)

   * `watched_branches` (text\[\], default `['dev']`)

   * `ignored_paths` (text\[\], default `['**/*.lock', '**/dist/**', '**/*.min.js']`)

   * `policy_instructions` (text, repo-specific admin rules)

   * `require_linked_issue` (boolean, default `true`)

   * `default_model_profile` (`'fast' | 'deep'`, default `'fast'`)

   * `is_active` (boolean, default `true`)

   * `created_at`, `updated_at`

2. **`repo_dependencies`** (Cross-service awareness)

   * `id` (UUID PK)

   * `source_repo_id` (UUID FK -> `repos.id`)

   * `target_repo_id` (UUID FK -> `repos.id`)

   * `relationship` (text, e.g. `'calls_http_api' | 'consumes_event' | 'shares_index'`)

   * `contract_hint` (text, e.g. paths to OpenAPI specs, proto files, or endpoint prefixes)

3. **`kb_documents`**

   * `id` (UUID PK)

   * `scope` (`'org' | 'repo' | 'service'`)

   * `repo_id` (UUID nullable FK -> `repos.id`)

   * `title` (text)

   * `category` (`'prd' | 'policy' | 'architecture' | 'convention' | 'pricing' | 'admin_note'`)

   * `status` (`'draft' | 'active' | 'retired'`, default `'active'`)

   * `supersedes_doc_id` (UUID nullable FK -> `kb_documents.id`)

   * `source_filename` (text, nullable)

   * `content_hash` (text)

   * `effective_from` (timestamptz, default `now()`)

   * `created_by` (text), `created_at`, `updated_at`

4. **`kb_chunks`**

   * `id` (UUID PK)

   * `doc_id` (UUID FK -> `kb_documents.id` ON DELETE CASCADE)

   * `chunk_index` (int)

   * `heading_or_page` (text)

   * `content` (text)

   * `embedding` (`vector(1536)` — adjust dim to chosen embedding model)

5. **`pr_states`**

   * `id` (UUID PK)

   * `repo_id` (UUID FK -> `repos.id`)

   * `pr_number` (int)

   * `target_branch` (text)

   * `head_sha` (text)

   * `last_reviewed_sha` (text, nullable)

   * `linked_issues` (jsonb — `[{ id, title, url, acceptance_criteria, scope_exclusions }]`)

   * `latest_decision` (`'approved' | 'changes_requested' | 'requires_verification' | 'overridden'`)

   * `ci_state` (text, nullable)

   * `summary_md` (text)

   * `github_review_id` (text, nullable)

   * `updated_at` (timestamptz)

   * Unique index on `(repo_id, pr_number)`

6. **`review_findings`**

   * `id` (UUID PK)

   * `pr_state_id` (UUID FK -> `pr_states.id` ON DELETE CASCADE)

   * `fingerprint` (text — stable hash of rule/issue + file + logical concern)

   * `source` (`'issue_ac' | 'kb_policy' | 'code_quality' | 'security' | 'cross_repo'`)

   * `severity` (`'blocker' | 'warning' | 'suggestion'`)

   * `status` (`'open' | 'resolved' | 'withdrawn' | 'overridden_by_admin'`)

   * `file_path` (text, nullable)

   * `line` (int, nullable)

   * `side` (`'RIGHT' | 'LEFT'`, default `'RIGHT'`)

   * `title` (text)

   * `evidence` (text — quote from code + issue/KB citation)

   * `external_thread_id` (text, nullable)

   * `created_at`, `updated_at`

7. **`notification_channels`**

   * `id` (UUID PK)

   * `repo_id` (UUID nullable FK -> `repos.id` — `null` = org-wide)

   * `platform` (`'slack' | 'telegram' | 'google_chat'`)

   * `name` (text)

   * `config_enc` (text — Slack webhook URL / Telegram `{ bot_token, chat_id, thread_id? }` / Google Chat webhook URL)

   * `events` (text\[\] — e.g. `['review.completed', 'blocker.detected', 'issue.missing', 'mention.replied', 'review.overridden']`)

   * `is_active` (boolean, default `true`)

8. **`audit_logs`**

   * `id` (UUID PK)

   * `actor` (text — `'bot'`, admin email/username, or GitHub username)

   * `action` (text — e.g. `'review.published'`, `'kb.retired'`, `'decision.overridden'`, `'manual_rereview'`)

   * `repo_id` (UUID nullable)

   * `pr_number` (int nullable)

   * `details` (jsonb)

   * `created_at` (timestamptz)

## 4. Provider & Port Interfaces

Keep all Git-platform specifics behind interfaces so adding GitLab/Bitbucket later requires zero changes to `src/review/`.

```
export interface ChangeRequest {
  provider: 'github' | 'gitlab' | 'bitbucket';
  repoFullName: string;
  number: number;
  title: string;
  body: string;
  author: string;
  sourceBranch: string;
  targetBranch: string;
  baseSha: string;
  headSha: string;
  isDraft: boolean;
  url: string;
}

export interface FileDiff {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  patch: string; // unified diff patch
  additions: number;
  deletions: number;
}

export interface GitProvider {
  verifyWebhook(headers: Record<string, string>, rawBody: Buffer): boolean;
  getChangeRequest(repo: RepoConfig, prNumber: number): Promise<ChangeRequest>;
  getDiff(repo: RepoConfig, baseSha: string, headSha: string): Promise<FileDiff[]>;
  getFileAtRef(repo: RepoConfig, path: string, ref: string): Promise<string | null>;
  getCiStatus(repo: RepoConfig, headSha: string): Promise<{ state: string; checks: { name: string; status: string; conclusion: string | null }[] }>;
  publishReview(repo: RepoConfig, prNumber: number, headSha: string, payload: PublishReviewPayload): Promise<{ reviewId: string; threadMap: Record<string, string> }>;
  replyToThread(repo: RepoConfig, prNumber: number, threadId: string, body: string): Promise<void>;
}

export interface IssueProvider {
  extractIssueRefs(text: string, repoFullName: string): { repoFullName: string; issueNumber: number }[];
  getIssue(repo: RepoConfig, repoFullName: string, issueNumber: number): Promise<LinkedIssue | null>;
}

```

**GitHub App Permissions (Minimum):**

* `Contents`: Read-only

* `Pull requests`: Read & write

* `Issues`: Read-only

* `Checks` / `Commit statuses`: Read-only

* Subscribe to webhook events: `pull_request` (`opened`, `synchronize`, `reopened`, `edited`), `issue_comment` (`created`), `pull_request_review_comment` (`created`).

## 5. The Stolen Review Harness (`src/review/`)

This pipeline is the heart of the system. Execute stages **in order** inside the `review_pr` worker job:

### Stage 1: `rule_gate.ts` (Deterministic Pre-Filter)

* Match `pr.targetBranch` against `repo.watched_branches` (exact or glob). Skip if unmatched.

* Skip if `pr.isDraft` (unless manual trigger from Admin UI).

* Compute **delta diff** if `pr_states.last_reviewed_sha` exists: `getDiff(last_reviewed_sha, head_sha)`. Fallback to full `base_sha..head_sha` if force-pushed / commit missing.

* Strip files matching `repo.ignored_paths`, binary diffs, and lockfiles.

* If no reviewable files remain, exit quietly (log to `audit_logs`).

* Check `linked_issues`: parse PR body, title, branch name, and recent comments.

  * If missing and `repo.require_linked_issue === true`, emit a `requires_verification` review with a clear prompt to link an issue—do **not** hallucinate business requirements.

### Stage 2: `bundler.ts` (Smart File Bundling)

Instead of sending 40 unrelated files in one prompt:

* Group changed files into compact bundles (target <= \~6,000 diff tokens per bundle) using heuristics:

  1. Same directory / module prefix (e.g., `src/payments/*`).

  2. Test files paired with their matching source files.

  3. Schema/migration/API contract files paired with controllers/handlers that touch them.

* Prioritize bundles containing high-risk paths (`auth`, `payment`, `billing`, `entitlement`, `migration`, `policy`, `gateway`).

### Stage 3: `grounder.ts` (Context Assembly)

For each PR (and each bundle):

* **Linked Issues:** Full goal, acceptance criteria, and explicit out-of-scope notes.

* **Authoritative KB Retrieval (`pgvector`):**

  * Query `kb_chunks` joined with `kb_documents` filtered strictly to `status = 'active'`.

  * Scope precedence boost: `service`/`repo` > `org`.

  * Always include document `title` + `heading_or_page` citation so findings can reference the exact policy.

* **Repo Policy Instructions:** `repo.policy_instructions`.

* **Prior Continuity Ledger:** All `open` and recently `resolved`/`withdrawn` findings from `review_findings` for this PR (so the model checks whether old blockers were fixed instead of duplicating them).

* **Cross-Repo Hints:** Query `repo_dependencies` where `source_repo_id = repo.id`. If the diff references a known sibling service URL/SDK/route, fetch the target file/contract snippet via `getFileAtRef` if available, and flag missing cross-repo changes explicitly as `cross_repo` dependencies rather than falsely blaming the current PR.

* **CI Status:** Include failing/pending check names.

### Stage 4: `reviewer.ts` (Tiered LLM Routing)

Use a single `LlmPort` supporting OpenAI-compatible and Anthropic APIs with prompt/prefix caching on static rules + KB summaries:

* **`fast` profile (default):** Small diffs, docs, routine follow-up pushes, `@bot` Q&A.

* **`deep` profile (escalation):** Automatically escalate when **any** of:

  * Repo sets `default_model_profile = 'deep'`.

  * High-risk path touched (auth, payments, billing, migrations, security).

  * Bundle diff > configurable token threshold.

  * Initial `fast` pass detects a potential `blocker` against an issue AC or KB policy.

Require **strict structured JSON output** (validated with Zod):

```
{
  "verdict": "approved | changes_requested | requires_verification",
  "summary_md": "Concise review summary covering what matches the issue and key gaps.",
  "implemented_correctly": ["..."],
  "findings": [
    {
      "fingerprint": "stable-short-key",
      "source": "issue_ac | kb_policy | code_quality | security | cross_repo",
      "severity": "blocker | warning | suggestion",
      "file_path": "src/...",
      "line": 42,
      "side": "RIGHT",
      "title": "Short title",
      "description": "Concrete explanation",
      "evidence": "Specific code path + issue/KB citation",
      "suggested_fix": "Optional concise guidance"
    }
  ],
  "resolved_finding_ids": ["uuid-of-previously-open-finding"],
  "cross_repo_notes": ["..."]
}

```

### Stage 5: `verifier.ts` (Noise Reduction & Line Validation)

Before posting anything to GitHub:

1. **Deterministic Hunk Validator:** Parse each `FileDiff.patch` into valid `(file_path, line, side)` coordinates. If a finding's line is outside the patch hunk, either snap to the nearest changed line in that hunk or demote it from inline comment to the top-level summary body. **Never let GitHub reject a whole review due to an invalid line number.**

2. **Blocker Evidence Gate (Second Pass):** If any finding has `severity === 'blocker'`, run a cheap/focused verifier prompt: *"Given only this diff hunk, the linked issue AC, and the cited KB snippet, is this blocker demonstrably violated in code? Reject vague, speculative, or out-of-scope claims."*

3. **Deduplication:** Drop any finding matching a `resolved`, `withdrawn`, or `overridden_by_admin` fingerprint unless the delta diff re-introduces the bug.

4. **Verdict Reconciliation:**

   * Any surviving `blocker` -> `changes_requested`

   * Missing issue / unresolved cross-repo dependency / failing CI -> `requires_verification`

   * Otherwise -> `approved`

### Stage 6: Publish, Persist & Notify

* Call `GitProvider.publishReview()` (note: GitHub PR reviews should use `COMMENT` or `REQUEST_CHANGES` based on verdict; never auto-merge).

* Upsert `pr_states` (`last_reviewed_sha = head_sha`) and `review_findings`.

* Log `review.published` to `audit_logs`.

* Enqueue `send_webhook` jobs for matching `notification_channels`.

## 6. Interactive `@bot` Mention Handler (`src/review/mention.ts`)

Trigger when `issue_comment` or `pull_request_review_comment` contains `@<BOT_HANDLE>` (ignore bot's own comments to prevent loops).

1. Load `pr_states`, open `review_findings`, the target comment thread, and latest diff (`head_sha`).

2. Load active KB docs relevant to the question/file.

3. Ask the LLM to:

   * Answer the engineer's question with code/issue/KB citations.

   * Re-evaluate a specific finding or file if asked (e.g., *"re-review the payment integration"*).

   * Return optional `status_updates: [{ finding_id, new_status: 'resolved' | 'withdrawn' | 'open', reason }]`.

4. Post reply via `GitProvider.replyToThread()`, update `review_findings`, write `audit_logs`, and emit `mention.replied` webhook.

## 7. Outbound Webhooks (`src/notify/`)

Normalize every event into one canonical JSON object:

```
{
  "event": "review.completed | blocker.detected | issue.missing | mention.replied | review.overridden",
  "repo": "org/service-a",
  "pr_number": 128,
  "pr_url": "https://github.com/org/service-a/pull/128",
  "branch": "dev",
  "decision": "changes_requested",
  "linked_issue": "#412",
  "blocker_count": 2,
  "summary": "Missing creator usage balance enforcement on Free to Watch publish path.",
  "timestamp": "2026-12-19T16:30:00Z"
}

```

Formatters:

* **Slack:** Incoming webhook URL with Block Kit (status badge, PR link, issue link, blocker count, short summary).

* **Telegram:** `POST https://api.telegram.org/bot<TOKEN>/sendMessage` with `chat_id`, optional `message_thread_id`, HTML escaping, and `disable_web_page_preview: true`.

* **Google Chat:** Incoming webhook URL with Cards v2 payload (header, sections, open PR button).

Retry failed deliveries 3 times with exponential backoff; log failures to `audit_logs`.

## 8. Admin API Endpoints (`src/admin/`)

Protect all `/admin/*` endpoints with session auth / OIDC / API key.

* `GET/POST/PATCH/DELETE /admin/repos` — connect repos, configure `watched_branches`, `ignored_paths`, `policy_instructions`, `default_model_profile`.

* `GET/POST/DELETE /admin/repos/:id/dependencies` — manage cross-repo links.

* `GET/POST/PATCH /admin/kb` — upload PDF/DOCX/MD/TXT, trigger ingestion/embedding, set `status` (`active` / `retired`), link `supersedes_doc_id`.

* `GET/POST/PATCH/DELETE /admin/webhooks` — configure Slack, Telegram, Google Chat channels + event filters + test ping button.

* `GET /admin/prs` — monitor review status, open blockers, `last_reviewed_sha`.

* `POST /admin/prs/:repoId/:prNumber/rereview` — manually enqueue a fresh review.

* `POST /admin/prs/:repoId/:prNumber/override` — admin override of decision or finding status (logged to `audit_logs`).

* `GET /admin/audit` — paginated audit history.

## 9. System Prompt Pack (Ready for Implementation)

Store these prompts in `src/review/prompts.ts` as versioned constants so they can be prefix-cached and evaluated cleanly.

### A. `REVIEWER_SYSTEM_PROMPT` (`src/review/reviewer.ts`)

```text
You are a senior, evidence-based engineering PR reviewer. Your primary job is NOT just style or syntax—it is verifying whether the code diff actually implements the linked issue's acceptance criteria and active business/architecture policies.

Rules:
1. Business-context first: Do not assume a feature is implemented just because a helper, route, or function name exists. Verify the actual control flow enforces the requirement.
2. Scope discipline: Never request features explicitly marked out of scope in the linked issue. Do not nitpick formatting, naming preferences, or unrelated legacy code.
3. Evidence required: Every finding MUST cite a specific changed file/line AND either (a) an issue acceptance criterion, (b) an active KB document title/section, or (c) a concrete bug/security risk visible in the diff.
4. Cross-repo awareness: If functionality depends on another service/repo, classify `source` as `"cross_repo"` and do not blame the current PR for unmerged sibling-repo changes.
5. Continuity: Review the provided `prior_findings` ledger. If a previously open finding is now fixed in the delta diff, include its ID in `resolved_finding_ids`. Do NOT re-raise findings already marked `resolved`, `withdrawn`, or `overridden_by_admin`.
6. Minimal noise: Prefer fewer, high-confidence findings over speculative suggestions.
7. Output STRICT JSON matching the required schema only—no markdown fences, no prose outside JSON.
```

### B. `VERIFIER_SYSTEM_PROMPT` (`src/review/verifier.ts` — Blocker Evidence Gate)

```text
You are a strict PR review verifier. Your only job is to eliminate false-positive, vague, speculative, or out-of-scope `blocker` findings BEFORE they are posted to engineers.

For each candidate blocker, inspect:
- The exact diff hunk
- The cited linked issue acceptance criteria (and scope exclusions)
- The cited active KB policy snippet

Decide:
- `keep`: The code demonstrably violates an in-scope requirement, active policy, or introduces a clear bug/security flaw.
- `downgrade`: Valid observation, but non-blocking (should be `warning` or `suggestion`).
- `drop`: Speculative, unsupported by the diff, already handled, or out of scope.

Return STRICT JSON:
{
  "decisions": [
    {
      "fingerprint": "string",
      "action": "keep | downgrade | drop",
      "new_severity": "blocker | warning | suggestion",
      "reason": "One concise sentence citing evidence"
    }
  ]
}
```

### C. `MENTION_SYSTEM_PROMPT` (`src/review/mention.ts` — `@bot` Thread Replies)

```text
You are a collaborative PR review bot replying directly inside a GitHub pull request thread after being mentioned by an engineer or administrator.

Rules:
1. Answer clearly and concisely using only evidence from the latest code diff, linked issue, active KB documents, and prior findings.
2. If the engineer provided new evidence or fixed the issue, acknowledge it plainly and emit a `status_updates` entry to mark the finding `resolved` or `withdrawn`.
3. If the requirement is still violated, explain exactly why with the specific file/line and issue/KB citation.
4. Never be defensive, and never invent business rules that are not in the issue or active KB.

Return STRICT JSON:
{
  "reply_md": "Concise, helpful reply posted in the thread.",
  "status_updates": [
    {
      "finding_id": "uuid",
      "new_status": "resolved | withdrawn | open",
      "reason": "Brief justification"
    }
  ]
}
```

## 10. Environment Variables (`.env.example`)

```
PORT=3000
DATABASE_URL=postgres://bot:bot@localhost:5432/pr_review_bot
REDIS_URL=redis://localhost:6379
ENCRYPTION_KEY=32-byte-base64-key
ADMIN_TOKEN=change-me

# GitHub App
GITHUB_APP_ID=
GITHUB_PRIVATE_KEY_BASE64=
GITHUB_WEBHOOK_SECRET=
BOT_HANDLE=my-pr-review-bot

# LLM Router (OpenAI-compatible / Anthropic)
LLM_FAST_BASE_URL=
LLM_FAST_API_KEY=
LLM_FAST_MODEL=
LLM_DEEP_BASE_URL=
LLM_DEEP_API_KEY=
LLM_DEEP_MODEL=
EMBEDDING_BASE_URL=
EMBEDDING_API_KEY=
EMBEDDING_MODEL=text-embedding-3-small

```

## 11. Step-by-Step Build Order (For Coding Agent)

Implement in this exact sequence, writing unit/integration tests at each milestone:

1. **Scaffold & DB:** Fastify/TypeScript (or FastAPI) project, Docker Compose (`postgres` w/ `pgvector` + `redis`), migrations, secret encryption helper, `/health`.

2. **GitHub Webhook + Basic Loop:** `GitHubAppAdapter`, signature verification, delivery deduplication, `watched_branches` filter, BullMQ `review_pr` job, simple comment posting.

3. **Notifier Module:** Slack, Telegram, and Google Chat formatters + retry queue + `/admin/webhooks` CRUD.

4. **KB Ingestion & Vector Search:** PDF/DOCX/MD/TXT parser, chunker, embedder, `active`/`retired` status, `pgvector` retrieval with scope precedence.

5. **The Harness (`rule_gate` -> `bundler` -> `grounder` -> `reviewer` -> `verifier`):** Structured Zod schema, hunk-line validation, second-pass blocker evidence gate, tiered `fast`/`deep` routing, `last_reviewed_sha` delta logic.

6. **Interactive `@bot` Mentions:** Thread context loading, reply posting, finding status updates.

7. **Admin UI & Audit Logs:** Simple pages for repos/branches, KB docs, dependencies, webhooks, PR monitor + manual re-review/override, audit log table.

8. **Verification & Shadow Eval:** Add a CLI script (`scripts/eval-pr.ts`) that runs the harness against 10–20 historical PRs and reports blocker precision, issue-AC catch rate, repeat-noise rate, and cost per PR.