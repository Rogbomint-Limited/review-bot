import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { getEnv } from '../config/env.js';

export const QUEUE_NAMES = {
  REVIEW_PR: 'review-pr',
  HANDLE_MENTION: 'handle-mention',
  INGEST_KB: 'ingest-kb',
  SEND_WEBHOOK: 'send-webhook',
} as const;

export interface ReviewPrJobData {
  repoId: string;
  prNumber: number;
  manual?: boolean;
  triggeredBy?: string;
}

export interface HandleMentionJobData {
  repoId: string;
  prNumber: number;
  commentId: number;
  threadId: string | null;
  commentBody: string;
  commentAuthor: string;
  filePath?: string | null;
  line?: number | null;
}

export interface IngestKbJobData {
  docId: string;
}

export interface SendWebhookJobData {
  channelId: string;
  event: CanonicalNotificationEvent;
}

export interface CanonicalNotificationEvent {
  event:
    | 'review.completed'
    | 'blocker.detected'
    | 'issue.missing'
    | 'mention.replied'
    | 'review.overridden'
    | 'webhook.test';
  repo: string;
  pr_number: number;
  pr_url: string;
  branch: string;
  decision: string;
  linked_issue: string | null;
  blocker_count: number;
  summary: string;
  timestamp: string;
}

let sharedRedis: Redis | null = null;

export function getRedisConnection(): Redis {
  if (!sharedRedis) {
    sharedRedis = new Redis(getEnv().REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
  }
  return sharedRedis;
}

export function createBullConnection(): Redis {
  return new Redis(getEnv().REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

let queuesCache: {
  reviewPr: Queue<ReviewPrJobData>;
  handleMention: Queue<HandleMentionJobData>;
  ingestKb: Queue<IngestKbJobData>;
  sendWebhook: Queue<SendWebhookJobData>;
} | null = null;

export function getQueues() {
  if (!queuesCache) {
    const connection = createBullConnection();
    queuesCache = {
      reviewPr: new Queue<ReviewPrJobData>(QUEUE_NAMES.REVIEW_PR, {
        connection,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 3000 },
          removeOnComplete: { count: 200 },
          removeOnFail: { count: 500 },
        },
      }),
      handleMention: new Queue<HandleMentionJobData>(QUEUE_NAMES.HANDLE_MENTION, {
        connection,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: { count: 200 },
          removeOnFail: { count: 500 },
        },
      }),
      ingestKb: new Queue<IngestKbJobData>(QUEUE_NAMES.INGEST_KB, {
        connection,
        defaultJobOptions: {
          attempts: 2,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: { count: 100 },
          removeOnFail: { count: 200 },
        },
      }),
      sendWebhook: new Queue<SendWebhookJobData>(QUEUE_NAMES.SEND_WEBHOOK, {
        connection,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: { count: 500 },
          removeOnFail: { count: 500 },
        },
      }),
    };
  }
  return queuesCache;
}

export async function closeQueues(): Promise<void> {
  if (queuesCache) {
    await Promise.all([
      queuesCache.reviewPr.close(),
      queuesCache.handleMention.close(),
      queuesCache.ingestKb.close(),
      queuesCache.sendWebhook.close(),
    ]);
    queuesCache = null;
  }
  if (sharedRedis) {
    await sharedRedis.quit();
    sharedRedis = null;
  }
}

export async function claimDeliveryId(deliveryId: string, ttlSeconds = 86400): Promise<boolean> {
  if (!deliveryId) return true;
  const redis = getRedisConnection();
  const result = await redis.set(`gh:delivery:${deliveryId}`, '1', 'EX', ttlSeconds, 'NX');
  return result === 'OK';
}
