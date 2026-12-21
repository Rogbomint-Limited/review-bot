import type { CanonicalNotificationEvent } from '../queue/queues.js';

export type NotificationPlatform = 'slack' | 'telegram' | 'google_chat';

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

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decisionLabel(decision: string): string {
  switch (decision) {
    case 'approved':
      return 'Approved';
    case 'changes_requested':
      return 'Changes Requested';
    case 'requires_verification':
      return 'Requires Verification';
    case 'overridden':
      return 'Overridden by Admin';
    default:
      return decision;
  }
}

function decisionEmoji(decision: string): string {
  switch (decision) {
    case 'approved':
      return '✅';
    case 'changes_requested':
      return '🛑';
    case 'requires_verification':
      return '⚠️';
    case 'overridden':
      return '🛡️';
    default:
      return 'ℹ️';
  }
}

export function formatSlackPayload(event: CanonicalNotificationEvent): Record<string, unknown> {
  const badge = `${decisionEmoji(event.decision)} *${decisionLabel(event.decision)}*`;
  const issueText = event.linked_issue ? ` · Issue: \`${event.linked_issue}\`` : '';
  return {
    text: `[${event.repo}] PR #${event.pr_number}: ${decisionLabel(event.decision)}`,
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: `${decisionEmoji(event.decision)} ${event.repo} — PR #${event.pr_number}`,
          emoji: true,
        },
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*Decision:*\n${badge}` },
          { type: 'mrkdwn', text: `*Blockers:*\n${event.blocker_count}` },
          { type: 'mrkdwn', text: `*Branch:*\n\`${event.branch}\`` },
          { type: 'mrkdwn', text: `*Event:*\n\`${event.event}\`` },
        ],
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `${event.summary}${issueText}`,
        },
      },
      ...(event.pr_url
        ? [
            {
              type: 'actions',
              elements: [
                {
                  type: 'button',
                  text: { type: 'plain_text', text: 'Open Pull Request', emoji: true },
                  url: event.pr_url,
                },
              ],
            },
          ]
        : []),
    ],
  };
}

export function formatTelegramMessage(event: CanonicalNotificationEvent): string {
  const header = `${decisionEmoji(event.decision)} <b>${escapeHtml(event.repo)}</b> — PR #${event.pr_number}`;
  const meta = [
    `<b>Decision:</b> ${escapeHtml(decisionLabel(event.decision))}`,
    `<b>Branch:</b> <code>${escapeHtml(event.branch)}</code>`,
    `<b>Blockers:</b> ${event.blocker_count}`,
    event.linked_issue ? `<b>Issue:</b> <code>${escapeHtml(event.linked_issue)}</code>` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const summary = escapeHtml(event.summary);
  const link = event.pr_url
    ? `\n\n<a href="${escapeHtml(event.pr_url)}">Open Pull Request</a>`
    : '';

  return `${header}\n${meta}\n\n${summary}${link}`;
}

export function formatGoogleChatPayload(event: CanonicalNotificationEvent): Record<string, unknown> {
  const widgets: Record<string, unknown>[] = [
    {
      decoratedText: {
        topLabel: 'Decision',
        text: `${decisionEmoji(event.decision)} ${decisionLabel(event.decision)}`,
      },
    },
    {
      decoratedText: {
        topLabel: 'Branch / Blockers',
        text: `${event.branch} · ${event.blocker_count} blocker(s)${event.linked_issue ? ` · Issue ${event.linked_issue}` : ''}`,
      },
    },
    {
      textParagraph: {
        text: event.summary,
      },
    },
  ];

  if (event.pr_url) {
    widgets.push({
      buttonList: {
        buttons: [
          {
            text: 'Open Pull Request',
            onClick: {
              openLink: { url: event.pr_url },
            },
          },
        ],
      },
    });
  }

  return {
    cardsV2: [
      {
        cardId: `pr-review-${event.repo}-${event.pr_number}-${Date.now()}`,
        card: {
          header: {
            title: `${event.repo} — PR #${event.pr_number}`,
            subtitle: event.event,
          },
          sections: [{ widgets }],
        },
      },
    ],
  };
}
