#!/usr/bin/env bash
set -euo pipefail

# Server-side pull-based deployment script for GHCR images.
# Example cron (every 5 minutes):
#   */5 * * * * cd /path/to/prod && ./scripts/deploy-pull.sh >> /var/log/pr-review-bot-deploy.log 2>&1

COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yaml}"
IMAGE="${APP_IMAGE:-ghcr.io/rogbomint-limited/review-bot:latest}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3005/health}"

if [ ! -f .env ]; then
  echo "[$(date -u +%FT%TZ)] Error: .env file not found in $(pwd)"
  exit 1
fi

OLD_DIGEST="$(docker image inspect --format='{{index .RepoDigests 0}}' "$IMAGE" 2>/dev/null || true)"

docker compose -f "$COMPOSE_FILE" pull api worker

NEW_DIGEST="$(docker image inspect --format='{{index .RepoDigests 0}}' "$IMAGE" 2>/dev/null || true)"

if [ -n "$OLD_DIGEST" ] && [ "$OLD_DIGEST" = "$NEW_DIGEST" ]; then
  echo "[$(date -u +%FT%TZ)] Already up to date ($NEW_DIGEST)"
  exit 0
fi

echo "[$(date -u +%FT%TZ)] New image detected ($NEW_DIGEST). Restarting containers..."
docker compose -f "$COMPOSE_FILE" up -d --remove-orphans

for i in $(seq 1 15); do
  if curl -sf "$HEALTH_URL" > /dev/null; then
    echo "[$(date -u +%FT%TZ)] Health check passed!"
    docker image prune -f > /dev/null 2>&1 || true
    exit 0
  fi
  sleep 2
done

echo "[$(date -u +%FT%TZ)] Health check timed out after 30 seconds!"
docker compose -f "$COMPOSE_FILE" logs --tail=50 api
exit 1
