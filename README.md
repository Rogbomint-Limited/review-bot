# Context-Aware PR Review Bot

A self-hosted, team-deployed AI Pull Request Review Bot built with **TypeScript (Fastify)**, **PostgreSQL 16 + `pgvector`**, **Redis + BullMQ**, and a **React + Tailwind Admin Control Plane**.

It connects to GitHub (with clean `GitProvider` / `IssueProvider` interfaces for GitLab/Bitbucket later), monitors configured branches (e.g. `dev`), verifies PR diffs against linked issues and versioned admin-managed Knowledge Base (KB) documents, responds to `@bot` PR thread mentions, tracks finding continuity across commits, and sends webhook notifications to **Slack**, **Telegram**, and **Google Chat**.

## Design Principles

- **Never auto-merge PRs.** Human reviewers retain final merge authority.
- **No SaaS multi-tenant bloat.** Built for internal engineering teams with OIDC/GitHub OAuth admin sign-in and encrypted credentials.
- **Deterministic-first review harness.** Diffs are filtered, bundled, grounded in active KB docs, validated against unified-diff hunks, and checked by a second-pass blocker evidence gate.
- **Active-only KB retrieval.** Only `status = 'active'` documents are eligible for `pgvector` retrieval.
- **Continuity across commits.** Persists `last_reviewed_sha` and finding state transitions so resolved/withdrawn/overridden findings are never repeated.

## Architecture

- **Fastify API & Webhook Service (`src/server.ts`)** — Exposes `/health`, `/webhooks/github`, `/admin/api/*`, and serves the built Admin UI at `/admin/`.
- **BullMQ Worker (`src/worker/index.ts`)** — Processes 4 isolated queues backed by Redis:
  - `review-pr` — 6-stage harness (`rule_gate` → `bundler` → `grounder` → `reviewer` → `verifier` → `state`)
  - `handle-mention` — Interactive `@bot` thread replies & finding status updates
  - `ingest-kb` — PDF/DOCX/MD/TXT parsing, chunking, and 1536-dim embeddings
  - `send-webhook` — Retried Slack, Telegram, and Google Chat notifications
- **PostgreSQL 16 + `pgvector`** — Stores repos, cross-repo dependencies, versioned KB docs & chunks (`vector(1536)` with HNSW index), PR review states, findings, notification channels, and audit logs.
- **Admin Web UI (`web/`)** — Vite + React + TypeScript + Tailwind CSS SPA with 5 views: **Reviews**, **Repositories**, **Knowledge Base**, **Webhooks**, and **Audit Log** (light/dark mode).

## Prerequisites

- **Node.js** 20+
- **pnpm** 9+
- **Docker** (for local PostgreSQL + `pgvector` and Redis)

## Quick Start

1. **Install dependencies**
   ```bash
   pnpm install
   pnpm --dir web install
   ```

2. **Configure environment**
   ```bash
   cp .env.example .env
   ```
   Generate secrets for `ENCRYPTION_KEY` and `SESSION_SECRET`:
   ```bash
   openssl rand -base64 32
   ```
   Fill in your GitHub App credentials, OIDC and/or GitHub OAuth credentials, and LLM/embedding API keys.

3. **Start PostgreSQL (`pgvector`) and Redis**
   ```bash
   docker compose up -d
   ```

4. **Push the database schema**
   ```bash
   pnpm db:push
   ```

5. **Run the API, worker, and (optional) UI dev server**
   ```bash
   # Terminal 1: Fastify API (serves built UI at http://localhost:3000/admin)
   pnpm dev:api

   # Terminal 2: BullMQ Worker
   pnpm dev:worker

   # Terminal 3 (optional): Vite dev server with hot reload on http://localhost:5173/admin/
   pnpm dev:web
   ```

## GitHub App Setup

Create a GitHub App with the following minimum permissions:

- **Contents:** Read-only
- **Pull requests:** Read & write
- **Issues:** Read-only
- **Checks / Commit statuses:** Read-only

Subscribe to webhook events pointing to `https://<your-host>/webhooks/github`:

- `pull_request` (`opened`, `synchronize`, `reopened`, `edited`)
- `issue_comment` (`created`)
- `pull_request_review_comment` (`created`)

## Admin Authentication

- **GitHub OAuth:** Set `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, and `GITHUB_OAUTH_REDIRECT_URI` (default `http://localhost:3000/admin/api/auth/callback/github`). Restrict access with `ALLOWED_GITHUB_LOGINS`, `ALLOWED_GITHUB_ORGS`, or `ALLOWED_ADMIN_EMAILS`.
- **OIDC (SSO):** Set `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, and `OIDC_REDIRECT_URI` (default `http://localhost:3000/admin/api/auth/callback/oidc`). Restrict access with `ALLOWED_ADMIN_EMAILS`.
- **API Bearer Token:** Optionally set `ADMIN_TOKEN` for headless scripts or CI calls using `Authorization: Bearer <ADMIN_TOKEN>`.

> In `production`, logins are denied if no allowlist is configured for the provider.

## Scripts

| Command | Description |
| --- | --- |
| `pnpm dev:api` | Start Fastify API in watch mode |
| `pnpm dev:worker` | Start BullMQ worker in watch mode |
| `pnpm dev:web` | Start Vite Admin UI dev server |
| `pnpm build` | Build backend (`dist/`) and frontend (`web/dist/`) |
| `pnpm start:api` | Run compiled API server |
| `pnpm start:worker` | Run compiled BullMQ worker |
| `pnpm db:generate` | Generate Drizzle SQL migrations |
| `pnpm db:migrate` | Run Drizzle migrations |
| `pnpm db:push` | Push Drizzle schema directly to PostgreSQL |
| `pnpm test` | Run Vitest unit and API smoke tests |
| `pnpm eval:pr <fixtures.json>` | Run the shadow evaluation harness against PR fixtures |

## Project Structure

```text
src/
  config/      # Zod env validation, AES-256-GCM secret crypto, pino logger
  db/          # Drizzle schema (PostgreSQL + pgvector) and pool
  queue/       # Redis connection, BullMQ queues, webhook delivery dedup
  providers/   # GitProvider interface + GitHubAppAdapter
  issues/      # IssueProvider interface + GitHubIssuesAdapter
  webhooks/    # /webhooks/github HMAC verification & routing
  kb/          # PDF/DOCX/MD/TXT parser, chunker, embedder, pgvector retriever
  llm/         # LlmPort (OpenAI-compatible & Anthropic) with fast/deep profiles
  review/      # rule_gate, bundler, grounder, reviewer, verifier, state, mention, prompts
  notify/      # Slack, Telegram, Google Chat formatters & sender
  admin/       # OIDC + GitHub OAuth auth middleware & /admin/api/* routes
  worker/      # BullMQ worker processors
  server.ts    # Fastify API server & static Admin UI hosting
web/           # Vite + React + TypeScript + Tailwind Admin Control Plane
scripts/       # Shadow eval CLI (eval-pr.ts)
tests/         # Vitest unit & API smoke tests
docker/        # Postgres pgvector init SQL
```

## License

This project is licensed under the **[Elastic License 2.0 (ELv2)](./LICENSE)** (source-available).

- **Allowed:** Individuals and companies may freely use, copy, distribute, and modify this software subject to the limitations in the license.
- **Not allowed:** You may not provide this software to third parties as a hosted or managed service (SaaS), circumvent any license key functionality, or alter/remove licensing or copyright notices.

For commercial or reseller licensing inquiries, contact the repository maintainers.
