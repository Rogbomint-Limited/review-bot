import { and, desc, eq, isNull, or } from "drizzle-orm";
import { db } from "../../../db/index.js";
import { decryptSecret, encryptSecret } from "../../../lib/crypto.js";
import { logger } from "../../../lib/logger.js";
import { getQueues } from "../../../queue/queues.js";
import { recordAuditEvent } from "../../audit/index.js";
import { notificationChannels, type NotificationChannelRow } from "../schema.js";
import type {
	CanonicalNotificationEvent,
	GoogleChatWebhookConfig,
	SlackWebhookConfig,
	TelegramWebhookConfig,
} from "../types/notification.types.js";
import type {
	CreateWebhookInput,
	PatchWebhookInput,
} from "../validators/notification.validator.js";
import {
	formatGoogleChatPayload,
	formatSlackPayload,
	formatTelegramMessage,
} from "./formatters.js";

export async function listWebhookChannels(): Promise<NotificationChannelRow[]> {
	return db.select().from(notificationChannels).orderBy(desc(notificationChannels.createdAt));
}

export async function createWebhookChannel(
	input: CreateWebhookInput,
	actor: string,
): Promise<NotificationChannelRow> {
	const [created] = await db
		.insert(notificationChannels)
		.values({
			repoId: input.repoId ?? null,
			platform: input.platform,
			name: input.name,
			configEnc: encryptSecret(JSON.stringify(input.config)),
			events: input.events,
			isActive: input.isActive,
		})
		.returning();

	await recordAuditEvent({
		actor,
		action: "webhook.channel_created",
		repoId: created.repoId,
		details: {
			channelId: created.id,
			platform: created.platform,
			name: created.name,
		},
	});

	return created;
}

export async function updateWebhookChannel(
	id: string,
	input: PatchWebhookInput,
): Promise<NotificationChannelRow | null> {
	const update: Record<string, unknown> = { updatedAt: new Date() };
	if (input.name !== undefined) update.name = input.name;
	if (input.events !== undefined) update.events = input.events;
	if (input.isActive !== undefined) update.isActive = input.isActive;
	if (input.repoId !== undefined) update.repoId = input.repoId;
	if (input.config !== undefined) update.configEnc = encryptSecret(JSON.stringify(input.config));

	const [updated] = await db
		.update(notificationChannels)
		.set(update)
		.where(eq(notificationChannels.id, id))
		.returning();

	return updated ?? null;
}

export async function deleteWebhookChannel(id: string): Promise<void> {
	await db.delete(notificationChannels).where(eq(notificationChannels.id, id));
}

export async function enqueueNotificationsForEvent(
	repoId: string | null,
	event: CanonicalNotificationEvent,
): Promise<number> {
	const channels = await db
		.select()
		.from(notificationChannels)
		.where(
			and(
				eq(notificationChannels.isActive, true),
				repoId
					? or(eq(notificationChannels.repoId, repoId), isNull(notificationChannels.repoId))
					: isNull(notificationChannels.repoId),
			),
		);

	const matching = channels.filter(
		(ch) => ch.events.includes(event.event) || event.event === "webhook.test",
	);

	const queues = getQueues();
	for (const channel of matching) {
		await queues.sendWebhook.add("send_webhook", {
			channelId: channel.id,
			event,
		});
	}
	return matching.length;
}

export async function sendWebhookToChannel(
	channelId: string,
	event: CanonicalNotificationEvent,
	fetchImpl: typeof fetch = fetch,
): Promise<void> {
	const [channel] = await db
		.select()
		.from(notificationChannels)
		.where(eq(notificationChannels.id, channelId))
		.limit(1);

	if (!channel || !channel.isActive) {
		return;
	}

	const rawConfig = decryptSecret(channel.configEnc);
	const config = JSON.parse(rawConfig) as Record<string, unknown>;

	let response: Response;
	if (channel.platform === "slack") {
		const slackCfg = config as unknown as SlackWebhookConfig;
		response = await fetchImpl(slackCfg.webhook_url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(formatSlackPayload(event)),
		});
	} else if (channel.platform === "telegram") {
		const tgCfg = config as unknown as TelegramWebhookConfig;
		const body: Record<string, unknown> = {
			chat_id: tgCfg.chat_id,
			text: formatTelegramMessage(event),
			parse_mode: "HTML",
			disable_web_page_preview: true,
		};
		if (tgCfg.thread_id) {
			body.message_thread_id = tgCfg.thread_id;
		}
		response = await fetchImpl(`https://api.telegram.org/bot${tgCfg.bot_token}/sendMessage`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
	} else if (channel.platform === "google_chat") {
		const gchatCfg = config as unknown as GoogleChatWebhookConfig;
		response = await fetchImpl(gchatCfg.webhook_url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(formatGoogleChatPayload(event)),
		});
	} else {
		throw new Error(`Unsupported notification platform: ${String(channel.platform)}`);
	}

	if (!response.ok) {
		const errText = await response.text().catch(() => "");
		const msg = `Webhook delivery failed (${channel.platform} HTTP ${response.status}): ${errText.slice(0, 300)}`;
		logger.warn({ channelId, platform: channel.platform, status: response.status }, msg);
		await recordAuditEvent({
			actor: "bot",
			action: "webhook.delivery_failed",
			repoId: channel.repoId,
			prNumber: event.pr_number || null,
			details: {
				channelId,
				platform: channel.platform,
				event: event.event,
				status: response.status,
				error: errText.slice(0, 300),
			},
		});
		throw new Error(msg);
	}
}
