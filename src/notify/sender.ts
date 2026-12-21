import { and, eq, isNull, or } from 'drizzle-orm';
import { decryptSecret } from '../config/crypto.js';
import { logger } from '../config/logger.js';
import { db } from '../db/index.js';
import { auditLogs, notificationChannels } from '../db/schema.js';
import { getQueues, type CanonicalNotificationEvent } from '../queue/queues.js';
import {
  formatGoogleChatPayload,
  formatSlackPayload,
  formatTelegramMessage,
  type GoogleChatWebhookConfig,
  type SlackWebhookConfig,
  type TelegramWebhookConfig,
} from './formatters.js';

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
    (ch) => ch.events.includes(event.event) || event.event === 'webhook.test',
  );

  const queues = getQueues();
  for (const channel of matching) {
    await queues.sendWebhook.add('send_webhook', { channelId: channel.id, event });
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
  if (channel.platform === 'slack') {
    const slackCfg = config as unknown as SlackWebhookConfig;
    response = await fetchImpl(slackCfg.webhook_url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(formatSlackPayload(event)),
    });
  } else if (channel.platform === 'telegram') {
    const tgCfg = config as unknown as TelegramWebhookConfig;
    const body: Record<string, unknown> = {
      chat_id: tgCfg.chat_id,
      text: formatTelegramMessage(event),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    };
    if (tgCfg.thread_id) {
      body.message_thread_id = tgCfg.thread_id;
    }
    response = await fetchImpl(`https://api.telegram.org/bot${tgCfg.bot_token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } else if (channel.platform === 'google_chat') {
    const gchatCfg = config as unknown as GoogleChatWebhookConfig;
    response = await fetchImpl(gchatCfg.webhook_url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(formatGoogleChatPayload(event)),
    });
  } else {
    throw new Error(`Unsupported notification platform: ${String(channel.platform)}`);
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const msg = `Webhook delivery failed (${channel.platform} HTTP ${response.status}): ${errText.slice(0, 300)}`;
    logger.warn({ channelId, platform: channel.platform, status: response.status }, msg);
    await db.insert(auditLogs).values({
      actor: 'bot',
      action: 'webhook.delivery_failed',
      repoId: channel.repoId,
      prNumber: event.pr_number || null,
      details: { channelId, platform: channel.platform, event: event.event, status: response.status, error: errText.slice(0, 300) },
    });
    throw new Error(msg);
  }
}
