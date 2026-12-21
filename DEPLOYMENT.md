# Deployment Guide — PR Review Bot

This guide covers deploying the self-hosted **PR Review Bot** to production (one Fastify API process + one BullMQ Worker process + PostgreSQL 16 with `pgvector` + Redis 7).

## 1. Runtime Components

| Component | Entrypoint / Image | Notes |
| --- | --- | --- |
| **API & Admin UI** | `pnpm start:api` (`dist/server.js`) | Serves `/health`, `/webhooks/github`, `/admin/api/*`, and `web/dist` at `/admin/` |
| **Background Worker** | `pnpm start:worker` (`dist/worker/index.js`) | Consumes `review-pr`, `handle-mention`, `ingest-kb`, and `send-webhook` queues |
| **PostgreSQL 16 + `pgvector`** | `pgvector/pgvector:pg16` (or managed PG with `vector` extension) | Stores repos, KB docs + `vector(1536)` chunks, PR continuity state, and audit logs |
| **Redis 7** | `redis:7-alpine` (with AOF persistence) | Backs BullMQ queues and webhook delivery deduplication |

## 2. Pre-Deployment Checklist

1. **Generate production secrets**
   ```bash
   # Use two separate values for ENCRYPTION_KEY and SESSION_SECRET
   openssl rand -base64 32   # ENCRYPTION_KEY
   openssl rand -base64 32   # SESSION_SECRET
   openssl rand -hex 32      # GITHUB_WEBHOOK_SECRET
   openssl rand -hex 32      # ADMIN_TOKEN (optional, for headless API/CI calls)
   ```

2. **Prepare environment variables** (see [.env.example](file:///Users/devadeboye/myWork/organisations/devadeboye/pr-review-bot/.env.example))
   - `NODE_ENV=production`
   - `APP_BASE_URL=https://pr-bot.your-domain.com`
   - `DATABASE_URL=postgres://...` (must have `pgvector` enabled)
   - `REDIS_URL=redis://...` (or `rediss://...` for TLS)
   - `ENCRYPTION_KEY`, `SESSION_SECRET`, `GITHUB_WEBHOOK_SECRET`
   - **GitHub App:** `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY_BASE64`, `BOT_HANDLE`
   - **Admin Auth (at least one):**
     - GitHub OAuth: `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_OAUTH_REDIRECT_URI=https://pr-bot.your-domain.com/admin/api/auth/callback/github`
     - OIDC: `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI=https://pr-bot.your-domain.com/admin/api/auth/callback/oidc`
   - **Allowlists (required in production):**
     - `ALLOWED_ADMIN_EMAILS`, `ALLOWED_GITHUB_LOGINS`, and/or `ALLOWED_GITHUB_ORGS`
   - **LLM & Embeddings:** `LLM_FAST_*`, `LLM_DEEP_*`, `EMBEDDING_*`

   > **Important:** In `NODE_ENV=production`, interactive logins are denied if no allowlist is set for the provider, and session cookies are marked `Secure` (HTTPS required).

## 3. Build the Project

```bash
pnpm install --frozen-lockfile
pnpm --dir web install --frozen-lockfile
pnpm build
```

This compiles:
- Backend TypeScript → `dist/`
- Admin Web UI → `web/dist/` (served automatically by Fastify at `/admin/`)

## 4. Initialize the Database

Ensure the `vector` and `pgcrypto` extensions exist on your PostgreSQL database:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
```

Then push the Drizzle schema (or run generated migrations):

```bash
DATABASE_URL="postgres://..." pnpm db:push
```

## 5. Deployment Options

### Option A: Single Linux VM (Docker Compose + Reverse Proxy)

1. Run **PostgreSQL (`pgvector`)** and **Redis** using [docker-compose.yml](file:///Users/devadeboye/myWork/organisations/devadeboye/pr-review-bot/docker-compose.yml) (or point `DATABASE_URL` / `REDIS_URL` to managed instances).
2. Run both Node processes under **PM2**, **systemd**, or Docker containers:
   ```bash
   # API server (listens on PORT, default 3000)
   NODE_ENV=production node dist/server.js

   # Background worker
   NODE_ENV=production node dist/worker/index.js
   ```
3. Put a TLS-terminating reverse proxy (**Caddy** or **Nginx**) in front of port `3000`:
   ```caddyfile
   pr-bot.your-domain.com {
     reverse_proxy localhost:3000
   }
   ```

### Option B: PaaS (Railway / Render / Fly.io)

Create **4 services** in the same project/private network:
1. **PostgreSQL** (with `pgvector` extension enabled)
2. **Redis** (with persistence enabled)
3. **API Web Service**
   - Build command: `pnpm install && pnpm --dir web install && pnpm build`
   - Start command: `pnpm start:api`
   - Health check path: `/health`
4. **Worker Service**
   - Build command: `pnpm install && pnpm build:api`
   - Start command: `pnpm start:worker`
   - Share the exact same environment variables as the API service.

## 6. Wire Up GitHub & OAuth URLs

Once your HTTPS domain is live, update:

1. **GitHub App → General**
   - **Homepage URL:** `https://pr-bot.your-domain.com`
   - **Webhook URL:** `https://pr-bot.your-domain.com/webhooks/github`
   - **Webhook secret:** same value as `GITHUB_WEBHOOK_SECRET`
   - Install the app on your target org/repositories.

2. **GitHub OAuth App** (if using GitHub login)
   - **Homepage URL:** `https://pr-bot.your-domain.com`
   - **Authorization callback URL:** `https://pr-bot.your-domain.com/admin/api/auth/callback/github`

3. **OIDC Provider** (if using SSO)
   - Add redirect URI: `https://pr-bot.your-domain.com/admin/api/auth/callback/oidc`

## 7. Post-Deployment Verification

1. **Health check:**
   ```bash
   curl https://pr-bot.your-domain.com/health
   ```
   Expect `{"status":"ok","service":"pr-review-bot",...}`.
2. **Admin UI login:** Open `https://pr-bot.your-domain.com/admin`, sign in via GitHub OAuth or OIDC.
3. **Connect a repo:** In **Repositories**, add `org/repo`, its watched branch (e.g. `dev`), and the GitHub App Installation ID.
4. **Test notifications:** In **Webhooks**, add your Slack, Telegram, or Google Chat channel and click **Test Ping**.
5. **Verify webhook delivery:** Open a test PR against the watched branch and check **GitHub App → Advanced → Recent Deliveries** for a `202 Accepted` response, then confirm the review appears in **Reviews**.

## 8. Operations & Security Notes

- **Backups:** Schedule daily backups for PostgreSQL (stores repos, KB docs, PR state, and audit logs). Redis only holds transient queue state and webhook dedup keys.
- **Secret rotation:** If you rotate `SESSION_SECRET`, existing admin sessions will simply need to sign in again. Rotating `ENCRYPTION_KEY` requires re-encrypting stored `repos.credentials_enc` and `notification_channels.config_enc`.
- **Logs:** Both API and worker emit structured JSON logs via `pino` to stdout—collect them with your host's log driver.
