import type { NotificationChannelRow } from "../schema.js";

export type WebhookChannelDto = Omit<NotificationChannelRow, "configEnc">;

export function toWebhookChannelDto(row: NotificationChannelRow): WebhookChannelDto {
	const { configEnc: _enc, ...rest } = row;
	return rest;
}
