export type { NotificationChannelRow } from "../schema.js";
export type { CanonicalNotificationEvent } from "../../../queue/queues.js";

export type NotificationPlatform = "slack" | "telegram" | "google_chat";

export interface SlackWebhookConfig {
	webhook_url: string;
}

export interface TelegramWebhookConfig {
	bot_token: string;
	chat_id: string | number;
	thread_id?: number;
}

export interface GoogleChatWebhookConfig {
	webhook_url: string;
}
