import { and, eq } from "drizzle-orm";
import { db } from "../../../db/index.js";
import { GitHubAppAdapter } from "../../../integrations/git/github.adapter.js";
import type { GitProvider, RepoConfig } from "../../../integrations/git/types.js";
import { extractJsonObject } from "../../../integrations/llm/json.js";
import { TieredLlmAdapter } from "../../../integrations/llm/tiered-llm.adapter.js";
import type { LlmPort } from "../../../integrations/llm/types.js";
import { logger } from "../../../lib/logger.js";
import type { HandleMentionJobData } from "../../../queue/queues.js";
import { recordAuditEvent } from "../../audit/index.js";
import { retrieveActiveKbChunks } from "../../knowledge-base/index.js";
import { enqueueNotificationsForEvent } from "../../notifications/index.js";
import { getRepoById } from "../../repos/index.js";
import { prStates, reviewFindings } from "../schema.js";
import { mentionResponseSchema } from "../validators/review.validator.js";
import { MENTION_SYSTEM_PROMPT } from "./prompts.js";

export async function processHandleMentionJob(
	data: HandleMentionJobData,
	deps?: { gitProvider?: GitProvider; llm?: LlmPort },
): Promise<void> {
	const gitProvider = deps?.gitProvider ?? new GitHubAppAdapter();
	const llm = deps?.llm ?? new TieredLlmAdapter();

	const repoRow = await getRepoById(data.repoId);
	if (!repoRow || !repoRow.isActive) return;

	const repo: RepoConfig = {
		id: repoRow.id,
		provider: repoRow.provider,
		fullName: repoRow.fullName,
		installationId: repoRow.installationId,
		credentialsEnc: repoRow.credentialsEnc,
		watchedBranches: repoRow.watchedBranches,
		ignoredPaths: repoRow.ignoredPaths,
		policyInstructions: repoRow.policyInstructions,
		requireLinkedIssue: repoRow.requireLinkedIssue,
		defaultModelProfile: repoRow.defaultModelProfile,
	};

	const pr = await gitProvider.getChangeRequest(repo, data.prNumber);
	const diffs = await gitProvider.getDiff(repo, pr.baseSha, pr.headSha);

	const [prState] = await db
		.select()
		.from(prStates)
		.where(and(eq(prStates.repoId, repo.id), eq(prStates.prNumber, data.prNumber)))
		.limit(1);

	const findings = prState
		? await db.select().from(reviewFindings).where(eq(reviewFindings.prStateId, prState.id))
		: [];

	const kbChunks = await retrieveActiveKbChunks({
		queryText: `${data.commentBody}\n${data.filePath ?? ""}`,
		repoId: repo.id,
		limit: 5,
	});

	const relevantDiffs = data.filePath
		? diffs.filter((d) => d.path === data.filePath)
		: diffs.slice(0, 6);

	const userPrompt = JSON.stringify(
		{
			mention: {
				author: data.commentAuthor,
				body: data.commentBody,
				file_path: data.filePath ?? null,
				line: data.line ?? null,
			},
			pr: {
				repo: repo.fullName,
				number: pr.number,
				title: pr.title,
				branch: pr.targetBranch,
				head_sha: pr.headSha,
			},
			linked_issues: prState?.linkedIssues ?? [],
			prior_findings: findings.map((f) => ({
				id: f.id,
				status: f.status,
				severity: f.severity,
				file_path: f.filePath,
				line: f.line,
				title: f.title,
				evidence: f.evidence,
			})),
			active_kb_snippets: kbChunks.map((k) => ({
				title: k.title,
				heading: k.headingOrPage,
				content: k.content.slice(0, 800),
			})),
			diff_snippets: relevantDiffs.map((d) => ({
				path: d.path,
				patch: d.patch.slice(0, 2000),
			})),
		},
		null,
		2,
	);

	const res = await llm.completeJson({
		profile: "fast",
		systemPrompt: MENTION_SYSTEM_PROMPT,
		userPrompt,
		maxTokens: 800,
		temperature: 0.1,
	});

	if (res.finishReason === "length" || res.finishReason === "max_tokens") {
		logger.warn(
			{
				repo: repo.fullName,
				prNumber: data.prNumber,
				commentId: data.commentId,
				model: res.model,
				finishReason: res.finishReason,
				outputTokens: res.outputTokens,
			},
			"Mention LLM output truncated due to token limit",
		);
	}

	const parsed = mentionResponseSchema.parse(JSON.parse(extractJsonObject(res.text)));

	await gitProvider.replyToThread(repo, data.prNumber, data.threadId, parsed.reply_md);

	const updatedFindingIds: string[] = [];
	for (const update of parsed.status_updates) {
		if (
			!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(update.finding_id)
		) {
			continue;
		}
		await db
			.update(reviewFindings)
			.set({ status: update.new_status, updatedAt: new Date() })
			.where(eq(reviewFindings.id, update.finding_id));
		updatedFindingIds.push(update.finding_id);
	}

	const tokenUsage = {
		fastInputTokens: res.inputTokens,
		fastOutputTokens: res.outputTokens,
	};
	logger.info(
		{
			repo: repo.fullName,
			prNumber: data.prNumber,
			commentId: data.commentId,
			updatedFindingCount: updatedFindingIds.length,
			tokenUsage,
		},
		"Mention reply published",
	);

	await recordAuditEvent({
		actor: data.commentAuthor,
		action: "mention.replied",
		repoId: repo.id,
		prNumber: data.prNumber,
		details: {
			commentId: data.commentId,
			updatedFindingIds,
			statusUpdates: parsed.status_updates,
			tokenUsage,
		},
	});

	await enqueueNotificationsForEvent(repo.id, {
		event: "mention.replied",
		repo: repo.fullName,
		pr_number: pr.number,
		pr_url: pr.url,
		branch: pr.targetBranch,
		decision: prState?.latestDecision ?? "requires_verification",
		linked_issue: prState?.linkedIssues?.[0]?.id ?? null,
		blocker_count: findings.filter((f) => f.status === "open" && f.severity === "blocker").length,
		summary: `Replied to @bot mention from @${data.commentAuthor}${
			updatedFindingIds.length > 0 ? ` (${updatedFindingIds.length} finding(s) updated)` : ""
		}.`,
		timestamp: new Date().toISOString(),
	});
}
