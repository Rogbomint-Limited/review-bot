import type { FastifyInstance } from "fastify";
import { toWebhookChannelDto } from "../dtos/notification.dto.js";
import {
	createWebhookChannel,
	deleteWebhookChannel,
	listWebhookChannels,
	sendWebhookToChannel,
	updateWebhookChannel,
} from "../services/notification.service.js";
import {
	createWebhookSchema,
	patchWebhookSchema,
} from "../validators/notification.validator.js";

export async function registerNotificationRoutes(instance: FastifyInstance): Promise<void> {
	instance.get("/admin/api/webhooks", async () => {
		const rows = await listWebhookChannels();
		return rows.map(toWebhookChannelDto);
	});

	instance.post("/admin/api/webhooks", async (request, reply) => {
		const body = createWebhookSchema.parse(request.body);
		const created = await createWebhookChannel(body, request.adminUser?.email ?? "admin");
		return reply.code(201).send(toWebhookChannelDto(created));
	});

	instance.patch("/admin/api/webhooks/:id", async (request, reply) => {
		const { id } = request.params as { id: string };
		const body = patchWebhookSchema.parse(request.body);
		const updated = await updateWebhookChannel(id, body);
		if (!updated) return reply.code(404).send({ error: "Webhook channel not found" });
		return toWebhookChannelDto(updated);
	});

	instance.delete("/admin/api/webhooks/:id", async (request) => {
		const { id } = request.params as { id: string };
		await deleteWebhookChannel(id);
		return { ok: true };
	});

	instance.post("/admin/api/webhooks/:id/test", async (request, reply) => {
		const { id } = request.params as { id: string };
		try {
			await sendWebhookToChannel(id, {
				event: "webhook.test",
				repo: "pr-review-bot/health-check",
				pr_number: 0,
				pr_url: "",
				branch: "dev",
				decision: "approved",
				linked_issue: null,
				blocker_count: 0,
				summary: `Test notification sent by ${request.adminUser?.name ?? "Admin"}.`,
				timestamp: new Date().toISOString(),
			});
			return { ok: true };
		} catch (err) {
			return reply.code(502).send({
				error: err instanceof Error ? err.message : "Test ping failed",
			});
		}
	});
}
