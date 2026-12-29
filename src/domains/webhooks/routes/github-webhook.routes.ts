import type { FastifyInstance, FastifyRequest } from "fastify";
import { handleGithubWebhook } from "../services/github-webhook.service.js";
import { githubWebhookPayloadSchema } from "../validators/webhook.validator.js";

declare module "fastify" {
	interface FastifyRequest {
		rawBody?: Buffer;
	}
}

export async function registerWebhookRoutes(app: FastifyInstance): Promise<void> {
	app.register(async function webhookPlugin(instance) {
		// Capture raw body for HMAC signature verification inside webhook scope
		instance.addContentTypeParser(
			"application/json",
			{ parseAs: "buffer" },
			(req: FastifyRequest, body: Buffer, done) => {
				req.rawBody = body;
				try {
					const json = body.length > 0 ? JSON.parse(body.toString("utf8")) : {};
					done(null, json);
				} catch (err) {
					done(err as Error, undefined);
				}
			},
		);

		instance.post("/webhooks/github", async (request, reply) => {
			const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));
			const payload = githubWebhookPayloadSchema.parse(request.body ?? {});
			const result = await handleGithubWebhook({
				headers: request.headers,
				rawBody,
				payload,
			});
			return reply.code(result.statusCode).send(result.body);
		});
	});
}
