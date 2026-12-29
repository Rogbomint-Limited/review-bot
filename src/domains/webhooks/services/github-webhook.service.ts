import { and, eq } from "drizzle-orm";
import { getEnv } from "../../../config/env.js";
import { db } from "../../../db/index.js";
import { prStates } from "../../../db/schema.js";
import { GitHubAppAdapter } from "../../../integrations/git/github.adapter.js";
import { extractGithubIssueRefs } from "../../../integrations/issues/github.adapter.js";
import { logger } from "../../../lib/logger.js";
import { claimDeliveryId, getQueues } from "../../../queue/queues.js";
import { recordAuditEvent } from "../../audit/index.js";
import { getRepoByFullName } from "../../repos/index.js";
import type { InboundWebhookResult } from "../types/webhook.types.js";
import { githubWebhookPayloadSchema } from "../validators/webhook.validator.js";

const githubProvider = new GitHubAppAdapter();

export async function handleGithubWebhook(params: {
	headers: Record<string, string | string[] | undefined>;
	rawBody: Buffer;
	payload: unknown;
}): Promise<InboundWebhookResult> {
	const { headers, rawBody } = params;
	const deliveryId = String(headers["x-github-delivery"] ?? "");
	const event = String(headers["x-github-event"] ?? "");

	if (!githubProvider.verifyWebhook(headers, rawBody)) {
		logger.warn({ deliveryId, event }, "Invalid GitHub webhook signature");
		return { statusCode: 401, body: { error: "Invalid webhook signature" } };
	}

	const payload = githubWebhookPayloadSchema.parse(params.payload ?? {}) as Record<string, any>;

	if (deliveryId) {
		const isFirst = await claimDeliveryId(deliveryId);
		if (!isFirst) {
			logger.info({ deliveryId, event }, "Duplicate GitHub webhook delivery ignored");
			return { statusCode: 200, body: { ok: true, deduplicated: true } };
		}
	}

	const repoFullName: string | undefined = payload?.repository?.full_name;
	if (!repoFullName) {
		return { statusCode: 200, body: { ok: true, ignored: "no repository" } };
	}

	const repo = await getRepoByFullName("github", repoFullName);
	if (!repo || !repo.isActive) {
		logger.info({ repoFullName, event }, "Webhook for unmanaged or inactive repo ignored");
		return { statusCode: 200, body: { ok: true, ignored: "repo not managed" } };
	}

	const queues = getQueues();
	const action = String(payload?.action ?? "");

	if (
		event === "pull_request" &&
		["opened", "synchronize", "reopened", "edited"].includes(action)
	) {
		const prNumber = Number(payload?.pull_request?.number);
		const headSha = String(payload?.pull_request?.head?.sha ?? "");
		if (!Number.isInteger(prNumber) || prNumber <= 0) {
			return { statusCode: 200, body: { ok: true, ignored: "invalid pr number" } };
		}

		if (action === "edited") {
			const changes = (payload?.changes ?? {}) as Record<string, unknown>;
			if (!changes.body && !changes.title && !changes.base) {
				return {
					statusCode: 200,
					body: { ok: true, ignored: "edit did not change body/title/base" },
				};
			}

			if (!changes.base && headSha) {
				const [existingState] = await db
					.select()
					.from(prStates)
					.where(and(eq(prStates.repoId, repo.id), eq(prStates.prNumber, prNumber)))
					.limit(1);

				if (existingState?.lastReviewedSha === headSha) {
					const prTitle = String(payload?.pull_request?.title ?? "");
					const prBody = String(payload?.pull_request?.body ?? "");
					const currentRefIds = new Set(
						extractGithubIssueRefs(`${prTitle}\n${prBody}`, repo.fullName).map((r) =>
							`${r.repoFullName}#${r.issueNumber}`.toLowerCase(),
						),
					);
					const existingRefIds = new Set(
						(existingState.linkedIssues ?? []).map((i) => i.id.toLowerCase()),
					);
					const hasNewIssueRef = [...currentRefIds].some((id) => !existingRefIds.has(id));
					if (!hasNewIssueRef) {
						return {
							statusCode: 200,
							body: { ok: true, ignored: "edit at reviewed sha added no new issue refs" },
						};
					}
				}
			}
		}

		const jobId =
			action === "edited"
				? `review-${repo.id}-${prNumber}-edited-${deliveryId || Date.now()}`
				: `review-${repo.id}-${prNumber}-${headSha.slice(0, 12) || action}`;
		await queues.reviewPr.add(
			"review_pr",
			{
				repoId: repo.id,
				prNumber,
				manual: false,
				triggeredBy: `github:${action}`,
			},
			{ jobId },
		);

		await recordAuditEvent({
			actor: payload?.sender?.login ?? "github",
			action: "webhook.pr_enqueued",
			repoId: repo.id,
			prNumber,
			details: { deliveryId, event, action, headSha },
		});

		return { statusCode: 202, body: { ok: true, queued: "review_pr", jobId } };
	}

	if (
		(event === "issue_comment" || event === "pull_request_review_comment") &&
		action === "created"
	) {
		const isPrComment =
			event === "pull_request_review_comment" || Boolean(payload?.issue?.pull_request);
		if (!isPrComment) {
			return { statusCode: 200, body: { ok: true, ignored: "not a pull request comment" } };
		}

		const botHandle = getEnv().BOT_HANDLE.toLowerCase().replace(/^@/, "");
		const commentBody = String(payload?.comment?.body ?? "");
		const commentAuthor = String(payload?.comment?.user?.login ?? "unknown");
		const senderType = String(payload?.comment?.user?.type ?? "");

		// Loop guard: ignore bot's own comments
		if (senderType.toLowerCase() === "bot" || commentAuthor.toLowerCase().includes(botHandle)) {
			return { statusCode: 200, body: { ok: true, ignored: "bot comment" } };
		}

		const mentionRe = new RegExp(`@${botHandle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
		if (!mentionRe.test(commentBody)) {
			return { statusCode: 200, body: { ok: true, ignored: "no bot mention" } };
		}

		const prNumber = Number(
			event === "pull_request_review_comment"
				? payload?.pull_request?.number
				: payload?.issue?.number,
		);
		const commentId = Number(payload?.comment?.id ?? 0);
		const threadId = payload?.comment?.in_reply_to_id
			? String(payload.comment.in_reply_to_id)
			: event === "pull_request_review_comment" && commentId
				? String(commentId)
				: null;

		await queues.handleMention.add(
			"handle_mention",
			{
				repoId: repo.id,
				prNumber,
				commentId,
				threadId,
				commentBody,
				commentAuthor,
				filePath: payload?.comment?.path ?? null,
				line: payload?.comment?.line ?? payload?.comment?.original_line ?? null,
			},
			{ jobId: `mention-${repo.id}-${commentId || Date.now()}` },
		);

		return { statusCode: 202, body: { ok: true, queued: "handle_mention" } };
	}

	return { statusCode: 200, body: { ok: true, ignored: `${event}:${action}` } };
}
