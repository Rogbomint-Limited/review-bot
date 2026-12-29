import { z } from "zod";
import { getEnv } from "../config/env.js";
import type { ChangeRequest, FileDiff, RepoConfig } from "../integrations/git/types.js";
import { extractJsonObject } from "../integrations/llm/json.js";
import type { LlmPort, ModelProfile } from "../integrations/llm/types.js";
import { logger } from "../lib/logger.js";
import type { ReviewBundle } from "./bundler.js";
import type { GroundedContext } from "./grounder.js";
import { REVIEWER_SYSTEM_PROMPT } from "./prompts.js";

export const findingSchema = z.object({
	fingerprint: z.string().min(1),
	source: z.enum(["issue_ac", "kb_policy", "code_quality", "security", "cross_repo"]),
	severity: z.enum(["blocker", "warning", "suggestion"]),
	file_path: z.string().nullable().default(null),
	line: z.number().int().positive().nullable().default(null),
	side: z.enum(["RIGHT", "LEFT"]).default("RIGHT"),
	title: z.string().min(1),
	description: z.string().default(""),
	evidence: z.string().default(""),
	suggested_fix: z.string().nullable().optional(),
});

export const reviewOutputSchema = z.object({
	verdict: z.enum(["approved", "changes_requested", "requires_verification"]),
	summary_md: z.string(),
	implemented_correctly: z.array(z.string()).default([]),
	findings: z.array(findingSchema).default([]),
	resolved_finding_ids: z.array(z.string()).default([]),
	cross_repo_notes: z.array(z.string()).default([]),
});

export type ReviewFindingDraft = z.infer<typeof findingSchema>;
export type ReviewOutput = z.infer<typeof reviewOutputSchema>;

export function chooseInitialProfile(
	repo: RepoConfig,
	bundle: ReviewBundle,
	deepTokenThreshold = 3500,
): ModelProfile {
	if (repo.defaultModelProfile === "deep") return "deep";
	if (bundle.isHighRisk) return "deep";
	if (bundle.estimatedTokens > deepTokenThreshold) return "deep";
	return "fast";
}

export function buildReviewerUserPrompt(params: {
	pr: ChangeRequest;
	bundle: ReviewBundle;
	context: GroundedContext;
	isDelta: boolean;
	allPrFiles?: FileDiff[];
	bundleIndex?: number;
	totalBundles?: number;
}): string {
	const { pr, bundle, context, isDelta, allPrFiles, bundleIndex, totalBundles } = params;

	const issuesBlock =
		context.linkedIssues.length > 0
			? context.linkedIssues
					.map(
						(i) =>
							`### Issue ${i.id}: ${i.title}\nAcceptance Criteria:\n${
								i.acceptance_criteria.length > 0
									? i.acceptance_criteria.map((ac) => `- ${ac}`).join("\n")
									: "(See description)"
							}\nScope Exclusions:\n${
								i.scope_exclusions.length > 0
									? i.scope_exclusions.map((ex) => `- ${ex}`).join("\n")
									: "(None specified)"
							}\nDescription:\n${i.body.slice(0, 1200)}`,
					)
					.join("\n\n")
			: "(No linked issues found)";

	const kbBlock =
		context.kbChunks.length > 0
			? context.kbChunks
					.map(
						(k) =>
							`### [KB:${k.scope}] ${k.title} — ${k.headingOrPage} (${k.category})\n${k.content}`,
					)
					.join("\n\n")
			: "(No active KB documents matched)";

	const priorBlock =
		context.priorFindings.length > 0 ? JSON.stringify(context.priorFindings, null, 2) : "[]";

	const crossRepoBlock =
		context.crossRepoHints.length > 0
			? context.crossRepoHints
					.map(
						(h) =>
							`- Target: ${h.targetRepoFullName} (${h.relationship}) hint: ${h.contractHint}${
								h.snippet ? `\nSnippet:\n${h.snippet}` : ""
							}`,
					)
					.join("\n")
			: "(None)";

	const failedChecks = context.ciStatus.checks
		.filter((c) => c.conclusion === "failure" || c.conclusion === "timed_out")
		.map((c) => c.name);

	const diffBlock = bundle.files
		.map(
			(f) =>
				`### File: ${f.path} (${f.status}, +${f.additions}/-${f.deletions})\n\`\`\`diff\n${f.patch}\n\`\`\``,
		)
		.join("\n\n");

	const bundlePaths = new Set(bundle.files.map((f) => f.path));
	const manifestSource = allPrFiles && allPrFiles.length > 0 ? allPrFiles : bundle.files;
	const manifestBlock = manifestSource
		.map((f) => {
			let tag: string;
			if (bundlePaths.has(f.path)) {
				tag = "IN THIS BUNDLE";
			} else if (f.patchOmitted || (!f.patch && (f.additions > 0 || f.deletions > 0))) {
				tag = "PATCH OMITTED BY PROVIDER — diff too large, do not assume file is missing";
			} else if (isDelta) {
				tag = "IN ANOTHER BUNDLE OR EARLIER COMMIT IN THIS PR — do not report as missing";
			} else {
				tag = "IN ANOTHER BUNDLE — reviewed separately, do not report as missing";
			}
			return `- \`${f.path}\` (${f.status}, +${f.additions}/-${f.deletions}) [${tag}]`;
		})
		.join("\n");

	const bundleHeader =
		bundleIndex !== undefined && totalBundles !== undefined
			? `Bundle ${bundleIndex + 1} of ${totalBundles}: ${bundle.label}`
			: bundle.label;

	return [
		`# Pull Request: ${pr.repoFullName}#${pr.number} — ${pr.title}`,
		`Author: ${pr.author} | Branch: ${pr.sourceBranch} -> ${pr.targetBranch} | Mode: ${isDelta ? "DELTA (since last reviewed SHA)" : "FULL"}`,
		`CI State: ${context.ciStatus.state}${failedChecks.length > 0 ? ` (failing: ${failedChecks.join(", ")})` : ""}`,
		context.policyInstructions
			? `\n## Repo Policy Instructions\n${context.policyInstructions}`
			: "",
		`\n## Linked Issues\n${issuesBlock}`,
		`\n## Active Knowledge Base Snippets\n${kbBlock}`,
		`\n## Cross-Repo Dependencies\n${crossRepoBlock}`,
		`\n## prior_findings\n\`\`\`json\n${priorBlock}\n\`\`\``,
		`\n## PR File Manifest (${manifestSource.length} changed files)\n${manifestBlock}`,
		`\n## Code Diff Bundle (${bundleHeader})\n${diffBlock}`,
	]
		.filter(Boolean)
		.join("\n");
}

function normalizeReviewPayload(raw: unknown): Record<string, unknown> {
	let obj: Record<string, unknown> =
		raw && typeof raw === "object" && !Array.isArray(raw)
			? { ...(raw as Record<string, unknown>) }
			: {};

	// Unwrap common single-key wrapper objects (e.g. { review: { ... } } or { result: { ... } })
	const wrapperKeys = ["review", "result", "output", "data"];
	if (!obj.verdict && !obj.summary_md) {
		for (const key of wrapperKeys) {
			const inner = obj[key];
			if (inner && typeof inner === "object" && !Array.isArray(inner)) {
				obj = { ...(inner as Record<string, unknown>) };
				break;
			}
		}
	}

	// Common key aliases from OpenAI-compatible / reasoning models
	if (!obj.verdict && typeof obj.decision === "string") {
		obj.verdict = obj.decision;
	}
	if (!obj.summary_md && typeof obj.summary === "string") {
		obj.summary_md = obj.summary;
	}
	if (!obj.findings && Array.isArray(obj.issues)) {
		obj.findings = obj.issues;
	}

	const findings = Array.isArray(obj.findings) ? obj.findings : [];
	if (!obj.verdict) {
		const hasBlocker = findings.some(
			(f) => f && typeof f === "object" && (f as Record<string, unknown>).severity === "blocker",
		);
		obj.verdict = hasBlocker ? "changes_requested" : "approved";
	}
	if (typeof obj.summary_md !== "string") {
		obj.summary_md = "";
	}

	return obj;
}

export function parseReviewOutput(rawText: string, model?: string): ReviewOutput {
	const jsonStr = extractJsonObject(rawText);
	try {
		const raw = JSON.parse(jsonStr);
		const normalized = normalizeReviewPayload(raw);
		return reviewOutputSchema.parse(normalized);
	} catch (err) {
		logger.warn(
			{ model, rawPreview: rawText.slice(0, 800), err },
			"Reviewer LLM output failed JSON/schema validation",
		);
		throw err;
	}
}

function isTruncatedFinishReason(finishReason?: string): boolean {
	return finishReason === "length" || finishReason === "max_tokens";
}

export async function runReviewerOnBundle(params: {
	repo: RepoConfig;
	pr: ChangeRequest;
	bundle: ReviewBundle;
	context: GroundedContext;
	isDelta: boolean;
	llm: LlmPort;
	allPrFiles?: FileDiff[];
	bundleIndex?: number;
	totalBundles?: number;
}): Promise<{
	output: ReviewOutput;
	profileUsed: ModelProfile;
	inputTokens: number;
	outputTokens: number;
	fastInputTokens: number;
	fastOutputTokens: number;
	deepInputTokens: number;
	deepOutputTokens: number;
}> {
	const { repo, pr, bundle, context, isDelta, llm, allPrFiles, bundleIndex, totalBundles } = params;
	const userPrompt = buildReviewerUserPrompt({
		pr,
		bundle,
		context,
		isDelta,
		allPrFiles,
		bundleIndex,
		totalBundles,
	});

	let fastIn = 0;
	let fastOut = 0;
	let deepIn = 0;
	let deepOut = 0;

	const recordUsage = (p: ModelProfile, inTok: number, outTok: number) => {
		if (p === "deep") {
			deepIn += inTok;
			deepOut += outTok;
		} else {
			fastIn += inTok;
			fastOut += outTok;
		}
	};

	const invokeAndParse = async (p: ModelProfile): Promise<ReviewOutput> => {
		const env = getEnv();
		const baseMaxTokens =
			p === "deep" ? env.LLM_DEEP_MAX_OUTPUT_TOKENS : env.LLM_FAST_MAX_OUTPUT_TOKENS;
		let nextMaxTokens: number | undefined;

		for (let attempt = 0; attempt < 2; attempt++) {
			const res = await llm.completeJson({
				profile: p,
				systemPrompt: REVIEWER_SYSTEM_PROMPT,
				userPrompt,
				temperature: 0.1,
				...(nextMaxTokens !== undefined ? { maxTokens: nextMaxTokens } : {}),
			});
			recordUsage(p, res.inputTokens, res.outputTokens);

			if (isTruncatedFinishReason(res.finishReason)) {
				const retryMaxTokens = Math.min(4096, baseMaxTokens * 2);
				logger.warn(
					{
						model: res.model,
						profile: p,
						finishReason: res.finishReason,
						attempt,
						outputTokens: res.outputTokens,
						retryMaxTokens: attempt === 0 ? retryMaxTokens : undefined,
					},
					"Reviewer LLM output truncated due to token limit",
				);
				if (attempt === 0) {
					nextMaxTokens = retryMaxTokens;
					continue;
				}
				throw new Error(
					`Reviewer LLM output truncated (finishReason=${res.finishReason}, model=${res.model})`,
				);
			}

			try {
				return parseReviewOutput(res.text, res.model);
			} catch (err) {
				if (attempt === 1) throw err;
			}
		}
		throw new Error("Unreachable");
	};

	let profile = chooseInitialProfile(repo, bundle);
	let parsed = await invokeAndParse(profile);

	// Auto-escalate fast -> deep if a potential blocker against issue AC or KB policy is detected
	const shouldEscalate =
		profile === "fast" &&
		parsed.findings.some(
			(f) => f.severity === "blocker" && (f.source === "issue_ac" || f.source === "kb_policy"),
		);

	if (shouldEscalate) {
		profile = "deep";
		parsed = await invokeAndParse(profile);
	}

	return {
		output: parsed,
		profileUsed: profile,
		inputTokens: fastIn + deepIn,
		outputTokens: fastOut + deepOut,
		fastInputTokens: fastIn,
		fastOutputTokens: fastOut,
		deepInputTokens: deepIn,
		deepOutputTokens: deepOut,
	};
}
