import fs from 'node:fs';
import path from 'node:path';
import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { ZodError } from 'zod';
import { registerAuthRoutes } from './admin/auth.js';
import { registerAdminRoutes } from './admin/routes.js';
import { getEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { closeDb } from './db/index.js';
import { closeQueues } from './queue/queues.js';
import { registerWebhookRoutes } from './webhooks/github.js';

export async function buildApp() {
  const env = getEnv();
  const app = Fastify({
    logger: { level: env.LOG_LEVEL },
    trustProxy: true,
  });

  await app.register(fastifyCookie);
  await app.register(fastifyCors, { origin: true, credentials: true });
  await app.register(fastifyMultipart, { limits: { fileSize: 20 * 1024 * 1024 } });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: 'Validation error', issues: err.issues });
    }
    const statusCode = (err as { statusCode?: number }).statusCode ?? 500;
    if (statusCode >= 500) {
      logger.error({ err }, 'Unhandled server error');
    }
    return reply.code(statusCode).send({ error: err instanceof Error ? err.message : 'Internal server error' });
  });

  app.get('/health', async () => ({
    status: 'ok',
    service: 'pr-review-bot',
    timestamp: new Date().toISOString(),
  }));

  await registerWebhookRoutes(app);
  await registerAuthRoutes(app);
  await registerAdminRoutes(app);

  // Serve built React Admin UI from web/dist if present
  const webDistDir = path.resolve(process.cwd(), 'web/dist');
  if (fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/admin/',
      decorateReply: false,
    });

    app.get('/', async (_req, reply) => reply.redirect('/admin/reviews'));
    app.get('/admin', async (_req, reply) => reply.redirect('/admin/reviews'));
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/admin') && !request.url.startsWith('/admin/api/')) {
        return reply.sendFile('index.html', webDistDir);
      }
      return reply.code(404).send({ error: 'Not found' });
    });
  } else {
    app.get('/', async () => ({
      service: 'pr-review-bot',
      adminUi: 'Run `pnpm build:web` to serve the Admin UI at /admin',
    }));
  }

  return { app, env };
}

async function main() {
  const { app, env } = await buildApp();

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down API server');
    await app.close();
    await closeQueues();
    await closeDb();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: env.PORT, host: env.HOST });
  logger.info({ port: env.PORT }, 'PR Review Bot API listening');
}

const isDirectRun = process.argv[1]?.endsWith('server.ts') || process.argv[1]?.endsWith('server.js');
if (isDirectRun) {
  main().catch((err) => {
    logger.fatal({ err }, 'Failed to start API server');
    process.exit(1);
  });
}
