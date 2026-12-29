FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.0.0 --activate
WORKDIR /app

# Build backend & frontend
FROM base AS builder
COPY package.json pnpm-lock.yaml* ./
RUN pnpm install --frozen-lockfile || pnpm install
COPY web/package.json web/pnpm-lock.yaml* ./web/
RUN pnpm --dir web install --frozen-lockfile || pnpm --dir web install

COPY tsconfig.json drizzle.config.ts ./
COPY src ./src
COPY web ./web
RUN pnpm build

# Production runtime
FROM base AS runner
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml* ./
RUN pnpm install --prod --frozen-lockfile || pnpm install --prod

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/web/dist ./web/dist
COPY drizzle ./drizzle
COPY drizzle.config.ts ./

EXPOSE 3000
CMD ["node", "dist/server.js"]
