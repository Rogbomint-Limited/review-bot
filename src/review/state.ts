import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index.js";
import { auditLogs, prStates, repos, reviewFindings } from "../db/schema.js";
import { GitHubAppAdapter } from "../integrations/git/github.adapter.js";
import type { GitProvider, RepoConfig, ReviewCommentInput } from "../integrations/git/types.js";
import { GitHubIssuesAdapter } from "../integrations/issues/github.adapter.js";
import type { IssueProvider } from "../integrations/issues/types.js";
import { TieredLlmAdapter } from "../integrations/llm/tiered-llm.adapter.js";
import type { LlmPort } from "../integrations/llm/types.js";
import { logger } from "../lib/logger.js";
import { enqueueNotificationsForEvent } from "../domains/notifications/index.js";
import { bundleChangedFiles } from "./bundler.js";
import { assembleGroundContext } from "./grounder.js";
import { runReviewerOnBundle } from "./reviewer.js";
import { runRuleGate } from "./rule_gate.js";
import {
	buildValidLineMap,
	deduplicateFindings,
	reconcileVerdict,
	runBlockerEvidenceGate,
	validateFindingCoordinates,
	type VerifiedFinding,
} from "./verifier.js";

const ALERT_TYPE_BY_SEVERITY: Record<VerifiedFinding["severity"], string> = {
	blocker: "CAUTION",
	warning: "WARNING",
	suggestion: "TIP",
};

const SOURCE_LABEL_MAP: Record<VerifiedFinding["source"], string> = {
	issue_ac: "Acceptance Criteria",
	kb_policy: "Policy",
	code_quality: "Code Quality",
	security: "Security",
	cross_repo: "Cross-Repo",
};

function quoteLines(text: string): string {
	return text
		.split(/\r?\n/)
		.map((line) => (line.length > 0 ? `> ${line}` : ">"))
		.join("\n");
}

export function formatFindingMarkdown(f: VerifiedFinding): string {
	const alertType = ALERT_TYPE_BY_SEVERITY[f.severity] ?? "NOTE";
	const sourceLabel = SOURCE_LABEL_MAP[f.source] ?? f.source;
	const location = f.file_path ? `\`${f.file_path}${f.line ? `:${f.line}` : ""}\`` : null;

	const headerLines = [`> [!${alertType}]`, `> **${f.title}** · \`${sourceLabel}\``];
	if (location) {
		headerLines.push(`> ${location}`);
	}

	const description = f.description.trim();
	if (description) {
		headerLines.push(">", quoteLines(description));
	}

	const sections: string[] = [headerLines.join("\n")];

	const suggestedFix = f.suggested_fix?.trim();
	if (suggestedFix) {
		if (suggestedFix.startsWith("```suggestion")) {
			sections.push(`**Suggested fix:**\n${suggestedFix}`);
		} else {
			sections.push(`**Suggested fix:** ${suggestedFix}`);
		}
	}

	const evidence = f.evidence.trim();
	if (evidence) {
		sections.push(
			`<details>\n<summary><sub>Evidence</sub></summary>\n\n<sub>${evidence}</sub>\n\n</details>`,
		);
	}

	return sections.join("\n\n");
}

function formatSummaryMarkdown(params: {
	verdict: "approved" | "changes_requested" | "requires_verification";
	summaries: string[];
	implemented: string[];
	nonInlineFindings: VerifiedFinding[];
	crossRepoNotes: string[];
	linkedIssueIds: string[];
	failedBundles?: number;
}): string {
	const headingMap = {
		approved: "✅ **PR Review Verdict: Approved**",
		changes_requested: "🛑 **PR Review Verdict: Changes Requested**",
		requires_verification: "⚠️ **PR Review Verdict: Requires Verification**",
	};

	const parts: string[] = [headingMap[params.verdict]];
	if (params.failedBundles && params.failedBundles > 0) {
		parts.push(
			`> [!WARNING]\n> **Incomplete review:** ${params.failedBundles} bundle${params.failedBundles === 1 ? "" : "s"} failed to review due to transient errors. Manual verification is recommended.`,
		);
	}
	if (params.linkedIssueIds.length > 0) {
		parts.push(`**Linked Issues:** ${params.linkedIssueIds.join(", ")}`);
	}
	const uniqueSummaries = [...new Set(params.summaries.map((s) => s.trim()).filter(Boolean))];
	if (uniqueSummaries.length === 1) {
		parts.push(uniqueSummaries[0]);
	} else if (uniqueSummaries.length > 1) {
		parts.push(
			`Reviewed **${uniqueSummaries.length} bundles** across this PR.\n\n<details>\n<summary>Per-bundle summary notes (${uniqueSummaries.length})</summary>\n\n${uniqueSummaries.map((s, idx) => `**Bundle ${idx + 1}:** ${s}`).join("\n\n")}\n\n</details>`,
		);
	}
	if (params.implemented.length > 0) {
		const uniqueImplemented = [...new Set(params.implemented.map((i) => i.trim()).filter(Boolean))];
		const maxVisible = 5;
		if (uniqueImplemented.length <= maxVisible) {
			parts.push(`### Implemented Correctly\n${uniqueImplemented.map((i) => `- ${i}`).join("\n")}`);
		} else {
			const top = uniqueImplemented.slice(0, maxVisible);
			const remaining = uniqueImplemented.length - maxVisible;
			parts.push(
				`### Implemented Correctly\n${top.map((i) => `- ${i}`).join("\n")}\n\n*(+${remaining} more verified items omitted)*`,
			);
		}
	}
	if (params.nonInlineFindings.length > 0) {
		parts.push(
			`### Findings\n\n${params.nonInlineFindings.map((f) => formatFindingMarkdown(f)).join("\n\n")}`,
		);
	}
	if (params.crossRepoNotes.length > 0) {
		parts.push(`### Cross-Repo Notes\n${params.crossRepoNotes.map((n) => `- ${n}`).join("\n")}`);
	}

	parts.push("---\n*Reviewed by PR Review Bot — human reviewers retain final merge authority.*");
	return parts.join("\n\n");
}

export async function processReviewPrJob(
	params: {
		repoId: string;
		prNumber: number;
		manual?: boolean;
		triggeredBy?: string;
	},
	deps?: {
		gitProvider?: GitProvider;
		issueProvider?: IssueProvider;
		llm?: LlmPort;
	},
): Promise<void> {
	const gitProvider = deps?.gitProvider ?? new GitHubAppAdapter();
	const issueProvider = deps?.issueProvider ?? new GitHubIssuesAdapter();
	const llm = deps?.llm ?? new TieredLlmAdapter();

	const [repoRow] = await db.select().from(repos).where(eq(repos.id, params.repoId)).limit(1);
	if (!repoRow || !repoRow.isActive) {
		logger.info({ repoId: params.repoId }, "Repo missing or inactive; skipping review");
		return;
	}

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

	const pr = await gitProvider.getChangeRequest(repo, params.prNumber);

	// Load or initialize pr_states
	const [existingState] = await db
		.select()
		.from(prStates)
		.where(eq(prStates.repoId, repo.id))
		.then((rows) => rows.filter((r) => r.prNumber === pr.number));

	const priorFindings = existingState
		? await db.select().from(reviewFindings).where(eq(reviewFindings.prStateId, existingState.id))
		: [];

	const gate = await runRuleGate({
		repo,
		pr,
		lastReviewedSha: existingState?.lastReviewedSha ?? null,
		manual: params.manual,
		gitProvider,
		issueProvider,
	});

	if (!gate.proceed) {
		if (gate.reason === "missing_linked_issue") {
			const summaryMd = [
				"⚠️ **PR Review Verdict: Requires Verification**",
				"No linked issue reference (e.g. `Fixes #123` or `org/repo#123`) was found in the PR title, description, branch name, or recent comments.",
				"Please link the relevant issue so requirements and acceptance criteria can be verified without guessing.",
				"---\n*Reviewed by PR Review Bot — human reviewers retain final merge authority.*",
			].join("\n\n");

			const { reviewId } = await gitProvider.publishReview(repo, pr.number, pr.headSha, {
				event: "COMMENT",
				body: summaryMd,
				comments: [],
			});

			await db
				.insert(prStates)
				.values({
					repoId: repo.id,
					prNumber: pr.number,
					title: pr.title,
					author: pr.author,
					prUrl: pr.url,
					targetBranch: pr.targetBranch,
					headSha: pr.headSha,
					lastReviewedSha: pr.headSha,
					linkedIssues: [],
					latestDecision: "requires_verification",
					summaryMd,
					githubReviewId: reviewId,
					updatedAt: new Date(),
				})
				.onConflictDoUpdate({
					target: [prStates.repoId, prStates.prNumber],
					set: {
						title: pr.title,
						author: pr.author,
						prUrl: pr.url,
						targetBranch: pr.targetBranch,
						headSha: pr.headSha,
						lastReviewedSha: pr.headSha,
						latestDecision: "requires_verification",
						summaryMd,
						githubReviewId: reviewId,
						updatedAt: new Date(),
					},
				});

			await db.insert(auditLogs).values({
				actor: "bot",
				action: "review.missing_issue",
				repoId: repo.id,
				prNumber: pr.number,
				details: { headSha: pr.headSha, reviewId },
			});

			await enqueueNotificationsForEvent(repo.id, {
				event: "issue.missing",
				repo: repo.fullName,
				pr_number: pr.number,
				pr_url: pr.url,
				branch: pr.targetBranch,
				decision: "requires_verification",
				linked_issue: null,
				blocker_count: 0,
				summary:
					"Missing linked issue reference; awaiting issue link before business-context review.",
				timestamp: new Date().toISOString(),
			});
			return;
		}

		await db.insert(auditLogs).values({
			actor: "bot",
			action: "review.skipped",
			repoId: repo.id,
			prNumber: pr.number,
			details: {
				reason: gate.reason,
				branch: pr.targetBranch,
				headSha: pr.headSha,
			},
		});
		return;
	}

	const ciStatus = await gitProvider.getCiStatus(repo, pr.headSha);
	const bundles = bundleChangedFiles(gate.files);
	const validLineMap = buildValidLineMap(gate.files);

	const allSummaries: string[] = [];
	const allImplemented: string[] = [];
	const allCrossRepoNotes: string[] = [];
	const allResolvedIds = new Set<string>();
	const allFindings = [];
	let modelProfileUsed: "fast" | "deep" = "fast";
	let lastContext = null;
	let fastInputTokens = 0;
	let fastOutputTokens = 0;
	let deepInputTokens = 0;
	let deepOutputTokens = 0;
	let failedBundles = 0;
	let lastBundleError: unknown = null;

	for (const [bundleIndex, bundle] of bundles.entries()) {
		const context = await assembleGroundContext({
			repo,
			bundle,
			linkedIssues: gate.linkedIssues,
			priorFindings,
			ciStatus,
			gitProvider,
		});
		lastContext = context;

		try {
			const res = await runReviewerOnBundle({
				repo,
				pr,
				bundle,
				context,
				isDelta: gate.isDelta,
				llm,
				allPrFiles: gate.allPrFiles,
				bundleIndex,
				totalBundles: bundles.length,
			});

			fastInputTokens += res.fastInputTokens;
			fastOutputTokens += res.fastOutputTokens;
			deepInputTokens += res.deepInputTokens;
			deepOutputTokens += res.deepOutputTokens;

			if (res.profileUsed === "deep") {
				modelProfileUsed = "deep";
			}

			if (res.output.summary_md) allSummaries.push(res.output.summary_md);
			allImplemented.push(...res.output.implemented_correctly);
			allCrossRepoNotes.push(...res.output.cross_repo_notes);
			res.output.resolved_finding_ids.forEach((id) => allResolvedIds.add(id));
			allFindings.push(...res.output.findings);
		} catch (err) {
			failedBundles++;
			lastBundleError = err;
			logger.error(
				{ repo: repo.fullName, prNumber: pr.number, bundleId: bundle.id, err },
				"Bundle review failed; continuing with remaining bundles to avoid re-billing completed bundles",
			);
		}
	}

	if (failedBundles === bundles.length && lastBundleError) {
		throw lastBundleError;
	}

	const coordValidated = validateFindingCoordinates(allFindings, validLineMap);
	const deduped = deduplicateFindings(coordValidated, priorFindings);
	const verifiedFindings = lastContext
		? await runBlockerEvidenceGate({
				findings: deduped,
				files: gate.files,
				allPrFiles: gate.allPrFiles,
				context: lastContext,
				llm,
				onUsage: ({ inputTokens, outputTokens }) => {
					fastInputTokens += inputTokens;
					fastOutputTokens += outputTokens;
				},
			})
		: deduped;

	const finalVerdict = reconcileVerdict({
		findings: verifiedFindings,
		ciStatus,
		hasFailedBundles: failedBundles > 0,
	});
	const inlineFindings = verifiedFindings.filter((f) => f.inlineValid && f.file_path && f.line);
	const nonInlineFindings = verifiedFindings.filter(
		(f) => !(f.inlineValid && f.file_path && f.line),
	);

	const summaryMd = formatSummaryMarkdown({
		verdict: finalVerdict,
		summaries: allSummaries,
		implemented: [...new Set(allImplemented)],
		nonInlineFindings,
		crossRepoNotes: [...new Set(allCrossRepoNotes)],
		linkedIssueIds: gate.linkedIssues.map((i) => i.id),
		failedBundles,
	});

	const inlineComments: ReviewCommentInput[] = inlineFindings.map((f) => ({
		fingerprint: f.fingerprint,
		path: f.file_path!,
		line: f.line!,
		side: f.side,
		body: formatFindingMarkdown(f),
	}));

	const githubEvent = finalVerdict === "changes_requested" ? "REQUEST_CHANGES" : "COMMENT";
	const { reviewId, threadMap } = await gitProvider.publishReview(repo, pr.number, pr.headSha, {
		event: githubEvent,
		body: summaryMd,
		comments: inlineComments,
	});

	const [savedState] = await db
		.insert(prStates)
		.values({
			repoId: repo.id,
			prNumber: pr.number,
			title: pr.title,
			author: pr.author,
			prUrl: pr.url,
			targetBranch: pr.targetBranch,
			headSha: pr.headSha,
			lastReviewedSha: pr.headSha,
			linkedIssues: gate.linkedIssues.map((i) => ({
				id: i.id,
				repoFullName: i.repoFullName,
				number: i.number,
				title: i.title,
				url: i.url,
				acceptance_criteria: i.acceptance_criteria,
				scope_exclusions: i.scope_exclusions,
			})),
			latestDecision: finalVerdict,
			ciState: ciStatus.state,
			modelProfile: modelProfileUsed,
			summaryMd,
			githubReviewId: reviewId,
			updatedAt: new Date(),
		})
		.onConflictDoUpdate({
			target: [prStates.repoId, prStates.prNumber],
			set: {
				title: pr.title,
				author: pr.author,
				prUrl: pr.url,
				targetBranch: pr.targetBranch,
				headSha: pr.headSha,
				lastReviewedSha: pr.headSha,
				linkedIssues: gate.linkedIssues.map((i) => ({
					id: i.id,
					repoFullName: i.repoFullName,
					number: i.number,
					title: i.title,
					url: i.url,
					acceptance_criteria: i.acceptance_criteria,
					scope_exclusions: i.scope_exclusions,
				})),
				latestDecision: finalVerdict,
				ciState: ciStatus.state,
				modelProfile: modelProfileUsed,
				summaryMd,
				githubReviewId: reviewId,
				updatedAt: new Date(),
			},
		})
		.returning();

	// Resolve findings marked fixed
	const resolvedUuids = [...allResolvedIds].filter((id) =>
		/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
	);
	if (resolvedUuids.length > 0) {
		await db
			.update(reviewFindings)
			.set({ status: "resolved", updatedAt: new Date() })
			.where(inArray(reviewFindings.id, resolvedUuids));
	}

	// Persist new findings (skip duplicates by fingerprint)
	const existingOpenByFp = new Set(
		priorFindings.filter((p) => p.status === "open").map((p) => p.fingerprint),
	);
	const newFindings = verifiedFindings.filter((f) => !existingOpenByFp.has(f.fingerprint));
	if (newFindings.length > 0) {
		await db.insert(reviewFindings).values(
			newFindings.map((f) => ({
				prStateId: savedState.id,
				fingerprint: f.fingerprint,
				source: f.source,
				severity: f.severity,
				status: "open" as const,
				filePath: f.file_path,
				line: f.line,
				side: f.side,
				title: f.title,
				description: f.description,
				evidence: f.evidence,
				suggestedFix: f.suggested_fix ?? null,
				externalThreadId: threadMap[f.fingerprint] ?? null,
			})),
		);
	}

	const blockerCount = verifiedFindings.filter((f) => f.severity === "blocker").length;
	const tokenUsage = {
		fastInputTokens,
		fastOutputTokens,
		deepInputTokens,
		deepOutputTokens,
		totalInputTokens: fastInputTokens + deepInputTokens,
		totalOutputTokens: fastOutputTokens + deepOutputTokens,
	};
	logger.info(
		{
			repo: repo.fullName,
			prNumber: pr.number,
			bundleCount: bundles.length,
			failedBundles,
			verdict: finalVerdict,
			tokenUsage,
		},
		"PR review completed",
	);
	await db.insert(auditLogs).values({
		actor: params.triggeredBy ?? "bot",
		action: "review.published",
		repoId: repo.id,
		prNumber: pr.number,
		details: {
			headSha: pr.headSha,
			isDelta: gate.isDelta,
			bundleCount: bundles.length,
			failedBundles,
			modelProfile: modelProfileUsed,
			verdict: finalVerdict,
			blockerCount,
			findingCount: verifiedFindings.length,
			reviewId,
			tokenUsage,
		},
	});

	const eventPayload = {
		event: blockerCount > 0 ? ("blocker.detected" as const) : ("review.completed" as const),
		repo: repo.fullName,
		pr_number: pr.number,
		pr_url: pr.url,
		branch: pr.targetBranch,
		decision: finalVerdict,
		linked_issue: gate.linkedIssues[0]?.id ?? null,
		blocker_count: blockerCount,
		summary: allSummaries[0]?.slice(0, 300) ?? `Review completed with verdict: ${finalVerdict}`,
		timestamp: new Date().toISOString(),
	};

	await enqueueNotificationsForEvent(repo.id, eventPayload);
	if (blockerCount > 0) {
		await enqueueNotificationsForEvent(repo.id, {
			...eventPayload,
			event: "review.completed",
		});
	}
}
