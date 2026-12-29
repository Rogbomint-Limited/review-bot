import fs from "node:fs";
import path from "node:path";
import fastifyCookie from "@fastify/cookie";
import fastifyCors from "@fastify/cors";
import fastifyMultipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { ZodError } from "zod";
import { getEnv } from "./config/env.js";
import { closeDb } from "./db/index.js";
import { registerAuditRoutes } from "./domains/audit/index.js";
import { registerAuthRoutes, requireAdminAuth } from "./domains/auth/index.js";
import { registerKbRoutes } from "./domains/knowledge-base/index.js";
import { registerNotificationRoutes } from "./domains/notifications/index.js";
import { registerRepoRoutes } from "./domains/repos/index.js";
import { registerReviewRoutes } from "./domains/reviews/index.js";
import { registerWebhookRoutes } from "./domains/webhooks/index.js";
import { logger } from "./lib/logger.js";
import { closeQueues } from "./queue/queues.js";

export async function buildApp() {
	const env = getEnv();
	const app = Fastify({
		logger: { level: env.LOG_LEVEL },
		trustProxy: true,
	});

	await app.register(fastifyCookie);
	await app.register(fastifyCors, { origin: true, credentials: true });
	await app.register(fastifyMultipart, {
		limits: { fileSize: 20 * 1024 * 1024 },
	});

	app.setErrorHandler((err, _request, reply) => {
		if (err instanceof ZodError) {
			return reply.code(400).send({ error: "Validation error", issues: err.issues });
		}
		const statusCode = (err as { statusCode?: number }).statusCode ?? 500;
		if (statusCode >= 500) {
			logger.error({ err }, "Unhandled server error");
		}
		return reply.code(statusCode).send({
			error: err instanceof Error ? err.message : "Internal server error",
		});
	});

	app.get("/health", async () => ({
		status: "ok",
		service: "pr-review-bot",
		timestamp: new Date().toISOString(),
	}));

	await registerWebhookRoutes(app);
	await registerAuthRoutes(app);
	await app.register(async function adminApiPlugin(instance) {
		instance.addHook("preHandler", requireAdminAuth);
		await registerRepoRoutes(instance);
		await registerNotificationRoutes(instance);
		await registerAuditRoutes(instance);
		await registerKbRoutes(instance);
		await registerReviewRoutes(instance);
	});

	// Serve built React Admin UI from web/dist if present
	const webDistDir = path.resolve(process.cwd(), "web/dist");
	if (fs.existsSync(webDistDir)) {
		await app.register(fastifyStatic, {
			root: webDistDir,
			prefix: "/admin/",
		});

		app.get("/", async (_req, reply) => reply.redirect("/admin/reviews"));
		app.get("/admin", async (_req, reply) => reply.redirect("/admin/reviews"));
		app.setNotFoundHandler(async (request, reply) => {
			if (request.url.startsWith("/admin") && !request.url.startsWith("/admin/api/")) {
				return reply.sendFile("index.html", webDistDir);
			}
			return reply.code(404).send({ error: "Not found" });
		});
	} else {
		app.get("/", async () => ({
			service: "pr-review-bot",
			adminUi: "Run `pnpm build:web` to serve the Admin UI at /admin",
		}));
	}

	return { app, env };
}

async function main() {
	const { app, env } = await buildApp();

	const shutdown = async (signal: string) => {
		logger.info({ signal }, "Shutting down API server");
		await app.close();
		await closeQueues();
		await closeDb();
		process.exit(0);
	};

	process.on("SIGTERM", () => void shutdown("SIGTERM"));
	process.on("SIGINT", () => void shutdown("SIGINT"));

	await app.listen({ port: env.PORT, host: env.HOST });
	logger.info({ port: env.PORT }, "PR Review Bot API listening");
}

const isDirectRun =
	process.argv[1]?.endsWith("server.ts") || process.argv[1]?.endsWith("server.js");
if (isDirectRun) {
	main().catch((err) => {
		logger.fatal({ err }, "Failed to start API server");
		process.exit(1);
	});
}
