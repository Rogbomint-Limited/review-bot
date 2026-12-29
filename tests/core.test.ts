import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { db } from "../src/db/index.js";
import { normalizeRepoIds, retrieveActiveKbChunks } from "../src/domains/knowledge-base/index.js";
import {
	createSessionToken,
	isEmailAllowed,
	isGithubUserAllowed,
	verifySessionToken,
} from "../src/domains/auth/index.js";
import { verifyGithubSignature } from "../src/integrations/git/github.adapter.js";
import {
	extractGithubIssueRefs,
	parseIssueSections,
} from "../src/integrations/issues/github.adapter.js";
import { decryptSecret, encryptSecret, hashContent } from "../src/lib/crypto.js";
import {
	escapeHtml,
	formatGoogleChatPayload,
	formatSlackPayload,
	formatTelegramMessage,
} from "../src/domains/notifications/index.js";
import { bundleChangedFiles } from "../src/review/bundler.js";
import { buildReviewerUserPrompt, runReviewerOnBundle } from "../src/review/reviewer.js";
import { filterDiffs, filterIgnoredFiles, matchesAnyGlob } from "../src/review/rule_gate.js";
import { formatFindingMarkdown } from "../src/review/state.js";
import {
	buildValidLineMap,
	deduplicateFindings,
	parseValidHunkLines,
	reconcileVerdict,
	runBlockerEvidenceGate,
	validateFindingCoordinates,
} from "../src/review/verifier.js";

describe("crypto helpers", () => {
	it("round-trips AES-256-GCM encryption", () => {
		const key = crypto.randomBytes(32).toString("base64");
		const secret = JSON.stringify({ webhook_url: "https://hooks.slack.com/services/T/B/X" });
		const enc = encryptSecret(secret, key);
		expect(enc).toMatch(/^v1:/);
		expect(enc).not.toContain("hooks.slack.com");
		expect(decryptSecret(enc, key)).toBe(secret);
	});

	it("produces deterministic sha256 content hashes", () => {
		expect(hashContent("hello")).toBe(hashContent("hello"));
		expect(hashContent("hello")).not.toBe(hashContent("world"));
	});
});

describe("admin OIDC / GitHub OAuth helpers", () => {
	it("signs and verifies session tokens", () => {
		const key = crypto.randomBytes(32).toString("base64");
		const user = {
			id: "42",
			email: "alice@example.com",
			name: "Alice",
			provider: "github" as const,
		};
		const token = createSessionToken(user, key);
		expect(verifySessionToken(token, key)).toEqual(user);
		expect(verifySessionToken(token, crypto.randomBytes(32).toString("base64"))).toBeNull();
	});

	it("enforces email and GitHub allowlists", () => {
		expect(isEmailAllowed("alice@company.com", ["alice@company.com"], true)).toBe(true);
		expect(isEmailAllowed("bob@company.com", ["alice@company.com"], true)).toBe(false);
		expect(isEmailAllowed("bob@company.com", [], true)).toBe(false);
		expect(isEmailAllowed("bob@company.com", [], false)).toBe(true);

		expect(
			isGithubUserAllowed({
				login: "octocat",
				email: "octo@github.com",
				orgs: ["my-org"],
				allowedLogins: [],
				allowedOrgs: ["my-org"],
				allowedEmails: [],
				isProduction: true,
			}),
		).toBe(true);

		expect(
			isGithubUserAllowed({
				login: "stranger",
				email: "stranger@other.com",
				orgs: ["other-org"],
				allowedLogins: ["octocat"],
				allowedOrgs: ["my-org"],
				allowedEmails: [],
				isProduction: true,
			}),
		).toBe(false);
	});
});

describe("GitHub webhook signature & issue parsing", () => {
	it("verifies HMAC-SHA256 signatures", () => {
		const secret = "top-secret";
		const body = Buffer.from(JSON.stringify({ action: "opened" }));
		const sig = `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;
		expect(verifyGithubSignature(secret, body, sig)).toBe(true);
		expect(verifyGithubSignature(secret, body, "sha256=bad")).toBe(false);
		expect(verifyGithubSignature("", body, sig)).toBe(false);
	});

	it("extracts local, cross-repo, and branch issue references", () => {
		const refs = extractGithubIssueRefs(
			"Closes #412 and relates to acme/billing#99 on branch feat/412-usage-check",
			"acme/api",
		);
		expect(refs).toEqual([
			{ repoFullName: "acme/billing", issueNumber: 99 },
			{ repoFullName: "acme/api", issueNumber: 412 },
		]);
	});

	it("extracts full GitHub issue URLs, markdown-wrapped refs, and no-space prefixes", () => {
		const refs = extractGithubIssueRefs(
			"See https://github.com/acme/web/issues/55, `#12`, **#34**, and Fixes#78.",
			"acme/api",
		);
		expect(refs).toEqual([
			{ repoFullName: "acme/web", issueNumber: 55 },
			{ repoFullName: "acme/api", issueNumber: 12 },
			{ repoFullName: "acme/api", issueNumber: 34 },
			{ repoFullName: "acme/api", issueNumber: 78 },
		]);
	});

	it("parses acceptance criteria and scope exclusions", () => {
		const parsed = parseIssueSections(`
## Acceptance Criteria
- [x] Enforce creator usage balance before publish
- [ ] Log audit event

## Out of Scope
- Mobile push notifications
`);
		expect(parsed.acceptance_criteria).toEqual([
			"Enforce creator usage balance before publish",
			"Log audit event",
		]);
		expect(parsed.scope_exclusions).toEqual(["Mobile push notifications"]);
	});
});

describe("rule_gate and bundler", () => {
	it("matches watched branches and filters ignored paths / lockfiles", () => {
		expect(matchesAnyGlob("dev", ["dev", "release/*"])).toBe(true);
		expect(matchesAnyGlob("release/v1.2", ["dev", "release/*"])).toBe(true);
		expect(matchesAnyGlob("main", ["dev"])).toBe(false);

		const filtered = filterDiffs(
			[
				{
					path: "src/payments/charge.ts",
					status: "modified",
					patch: "@@ -1 +1 @@\n-a\n+b",
					additions: 1,
					deletions: 1,
				},
				{
					path: "pnpm-lock.yaml",
					status: "modified",
					patch: "@@ -1 +1 @@\n-a\n+b",
					additions: 1,
					deletions: 1,
				},
				{
					path: "dist/bundle.js",
					status: "modified",
					patch: "@@ -1 +1 @@\n-a\n+b",
					additions: 1,
					deletions: 1,
				},
				{ path: "assets/logo.png", status: "added", patch: "", additions: 0, deletions: 0 },
			],
			["**/dist/**"],
		);
		expect(filtered.map((f) => f.path)).toEqual(["src/payments/charge.ts"]);
	});

	it("prioritizes high-risk bundles first", () => {
		const bundles = bundleChangedFiles([
			{
				path: "src/ui/button.ts",
				status: "modified",
				patch: "@@ -1 +1 @@\n+x",
				additions: 1,
				deletions: 0,
			},
			{
				path: "src/payments/charge.ts",
				status: "modified",
				patch: "@@ -1 +1 @@\n+y",
				additions: 1,
				deletions: 0,
			},
			{
				path: "src/payments/charge.test.ts",
				status: "modified",
				patch: "@@ -1 +1 @@\n+z",
				additions: 1,
				deletions: 0,
			},
		]);
		expect(bundles[0].isHighRisk).toBe(true);
		expect(bundles[0].files.map((f) => f.path)).toContain("src/payments/charge.ts");
	});

	it("keeps patch-omitted files in filterIgnoredFiles and pairs _test.dart files", () => {
		const raw = [
			{
				path: "lib/features/focus/focus_session.dart",
				status: "modified" as const,
				patch: "",
				additions: 239,
				deletions: 135,
				patchOmitted: true,
			},
			{
				path: "lib/features/focus/focus_session_test.dart",
				status: "added" as const,
				patch: "@@ -1 +1 @@\n+test",
				additions: 1,
				deletions: 0,
			},
			{
				path: "pnpm-lock.yaml",
				status: "modified" as const,
				patch: "@@ -1 +1 @@\n+lock",
				additions: 1,
				deletions: 0,
			},
		];

		expect(filterIgnoredFiles(raw, []).map((f) => f.path)).toEqual([
			"lib/features/focus/focus_session.dart",
			"lib/features/focus/focus_session_test.dart",
		]);
		expect(filterDiffs(raw, []).map((f) => f.path)).toEqual([
			"lib/features/focus/focus_session_test.dart",
		]);

		const dartBundles = bundleChangedFiles([
			{
				path: "lib/features/focus/focus_session.dart",
				status: "modified",
				patch: "@@ -1 +1 @@\n+a",
				additions: 1,
				deletions: 0,
			},
			{
				path: "lib/features/focus/focus_session_test.dart",
				status: "added",
				patch: "@@ -1 +1 @@\n+b",
				additions: 1,
				deletions: 0,
			},
		]);
		expect(dartBundles).toHaveLength(1);
		expect(dartBundles[0].files).toHaveLength(2);
	});

	it("packs small same-risk directory buckets into one bundle while keeping high-risk separate", () => {
		const bundles = bundleChangedFiles([
			{
				path: "lib/features/a.dart",
				status: "modified",
				patch: "@@ -1 +1 @@\n+a",
				additions: 1,
				deletions: 0,
			},
			{
				path: "lib/core/b.dart",
				status: "modified",
				patch: "@@ -1 +1 @@\n+b",
				additions: 1,
				deletions: 0,
			},
			{
				path: "test/a_test.dart",
				status: "added",
				patch: "@@ -1 +1 @@\n+c",
				additions: 1,
				deletions: 0,
			},
			{
				path: "lib/auth/token.dart",
				status: "modified",
				patch: "@@ -1 +1 @@\n+d",
				additions: 1,
				deletions: 0,
			},
		]);

		expect(bundles).toHaveLength(2);
		expect(bundles[0].isHighRisk).toBe(true);
		expect(bundles[0].files.map((f) => f.path)).toEqual(["lib/auth/token.dart"]);
		expect(bundles[1].isHighRisk).toBe(false);
		expect(bundles[1].files).toHaveLength(3);
	});
});

describe("verifier hunk validation & verdict reconciliation", () => {
	const samplePatch = [
		"@@ -10,4 +10,5 @@",
		" const a = 1;",
		"-const b = 2;",
		"+const b = 3;",
		"+const c = 4;",
		" return a + b;",
	].join("\n");

	it("parses valid LEFT and RIGHT hunk line numbers", () => {
		const valid = parseValidHunkLines(samplePatch);
		expect(valid.right.has(11)).toBe(true);
		expect(valid.right.has(12)).toBe(true);
		expect(valid.left.has(11)).toBe(true);
		expect(valid.right.has(500)).toBe(false);
	});

	it("snaps nearby lines and demotes far out-of-hunk lines", () => {
		const lineMap = buildValidLineMap([
			{ path: "src/app.ts", status: "modified", patch: samplePatch, additions: 2, deletions: 1 },
		]);
		const validated = validateFindingCoordinates(
			[
				{
					fingerprint: "f1",
					source: "issue_ac",
					severity: "blocker",
					file_path: "src/app.ts",
					line: 14, // within 3 lines of 13
					side: "RIGHT",
					title: "Near hunk",
					description: "",
					evidence: "",
				},
				{
					fingerprint: "f2",
					source: "code_quality",
					severity: "warning",
					file_path: "src/app.ts",
					line: 999,
					side: "RIGHT",
					title: "Far from hunk",
					description: "",
					evidence: "",
				},
			],
			lineMap,
		);
		expect(validated[0].inlineValid).toBe(true);
		expect(validated[1].inlineValid).toBe(false);
	});

	it("deduplicates resolved/withdrawn/overridden findings and reconciles verdicts", () => {
		const deduped = deduplicateFindings(
			[
				{
					fingerprint: "old-resolved",
					source: "kb_policy",
					severity: "blocker",
					file_path: "src/a.ts",
					line: 1,
					side: "RIGHT",
					title: "Old",
					description: "",
					evidence: "",
					inlineValid: true,
				},
				{
					fingerprint: "new-warning",
					source: "code_quality",
					severity: "warning",
					file_path: "src/b.ts",
					line: 2,
					side: "RIGHT",
					title: "New",
					description: "",
					evidence: "",
					inlineValid: true,
				},
			],
			[{ fingerprint: "old-resolved", status: "resolved" }],
		);
		expect(deduped.map((d) => d.fingerprint)).toEqual(["new-warning"]);
		expect(
			reconcileVerdict({ findings: deduped, ciStatus: { state: "success", checks: [] } }),
		).toBe("approved");
		expect(
			reconcileVerdict({
				findings: [{ ...deduped[0], severity: "blocker" }],
				ciStatus: { state: "success", checks: [] },
			}),
		).toBe("changes_requested");
		expect(
			reconcileVerdict({
				findings: deduped,
				ciStatus: { state: "success", checks: [] },
				hasFailedBundles: true,
			}),
		).toBe("requires_verification");
		expect(
			reconcileVerdict({
				findings: [{ ...deduped[0], severity: "blocker" }],
				ciStatus: { state: "success", checks: [] },
				hasFailedBundles: true,
			}),
		).toBe("changes_requested");
	});

	it("includes PR File Manifest in reviewer prompt for multi-bundle and omitted-patch files", () => {
		const inBundleFile = {
			path: "test/focus_timer_rebuild_isolation_test.dart",
			status: "added" as const,
			patch: "@@ -1 +1 @@\n+void main() {}",
			additions: 1,
			deletions: 0,
		};
		const otherBundleFile = {
			path: "lib/features/focus/screens/quick_focus_session_screen.dart",
			status: "modified" as const,
			patch: "@@ -1 +1 @@\n+// changed",
			additions: 90,
			deletions: 45,
		};
		const omittedFile = {
			path: "lib/features/focus/screens/focus_session_screen.dart",
			status: "modified" as const,
			patch: "",
			additions: 239,
			deletions: 135,
			patchOmitted: true,
		};

		const prompt = buildReviewerUserPrompt({
			pr: {
				provider: "github",
				repoFullName: "org/app",
				number: 62,
				title: "Isolate focus timer rebuilds",
				body: "",
				author: "dev",
				sourceBranch: "58-isolate-timer",
				targetBranch: "dev",
				baseSha: "base",
				headSha: "head",
				isDraft: false,
				url: "https://github.com/org/app/pull/62",
			},
			bundle: {
				id: "bundle-1",
				label: "test",
				files: [inBundleFile],
				estimatedTokens: 50,
				isHighRisk: false,
			},
			context: {
				linkedIssues: [],
				kbChunks: [],
				policyInstructions: "",
				priorFindings: [],
				crossRepoHints: [],
				ciStatus: { state: "success", checks: [] },
			},
			isDelta: false,
			allPrFiles: [inBundleFile, otherBundleFile, omittedFile],
			bundleIndex: 0,
			totalBundles: 2,
		});

		expect(prompt).toContain("## PR File Manifest (3 changed files)");
		expect(prompt).toContain(
			"test/focus_timer_rebuild_isolation_test.dart` (added, +1/-0) [IN THIS BUNDLE]",
		);
		expect(prompt).toContain(
			"lib/features/focus/screens/quick_focus_session_screen.dart` (modified, +90/-45) [IN ANOTHER BUNDLE",
		);
		expect(prompt).toContain(
			"lib/features/focus/screens/focus_session_screen.dart` (modified, +239/-135) [PATCH OMITTED BY PROVIDER",
		);
		expect(prompt).toContain("Bundle 1 of 2: test");
	});

	it("verifies issue_ac warnings and drops false-positive missing-file findings via manifest", async () => {
		let capturedUserPrompt = "";
		const mockLlm = {
			completeJson: async (req: { userPrompt: string }) => {
				capturedUserPrompt = req.userPrompt;
				return {
					text: JSON.stringify({
						decisions: [
							{
								fingerprint: "missing-file-warn",
								action: "drop",
								new_severity: "warning",
								reason: "focus_session_screen.dart is present in pr_file_manifest.",
							},
						],
					}),
					model: "mock",
					inputTokens: 10,
					outputTokens: 10,
				};
			},
		};

		const verified = await runBlockerEvidenceGate({
			findings: [
				{
					fingerprint: "missing-file-warn",
					source: "issue_ac",
					severity: "warning",
					file_path: "test/focus_timer_rebuild_isolation_test.dart",
					line: 1,
					side: "RIGHT",
					title: "focus_session_screen.dart missing from PR",
					description: "Only test file was changed.",
					evidence: "Not seen in diff",
					inlineValid: true,
				},
			],
			files: [
				{
					path: "test/focus_timer_rebuild_isolation_test.dart",
					status: "added",
					patch: "@@ -1 +1 @@\n+void main() {}",
					additions: 1,
					deletions: 0,
				},
			],
			allPrFiles: [
				{
					path: "test/focus_timer_rebuild_isolation_test.dart",
					status: "added",
					patch: "@@ -1 +1 @@\n+void main() {}",
					additions: 1,
					deletions: 0,
				},
				{
					path: "lib/features/focus/screens/focus_session_screen.dart",
					status: "modified",
					patch: "",
					additions: 239,
					deletions: 135,
					patchOmitted: true,
				},
			],
			context: {
				linkedIssues: [],
				kbChunks: [],
				policyInstructions: "",
				priorFindings: [],
				crossRepoHints: [],
				ciStatus: { state: "success", checks: [] },
			},
			llm: mockLlm,
		});

		expect(verified).toEqual([]);
		expect(capturedUserPrompt).toContain("pr_file_manifest");
		expect(capturedUserPrompt).toContain("focus_session_screen.dart");
	});
});

describe("notification formatters", () => {
	const sampleEvent = {
		event: "blocker.detected" as const,
		repo: "org/service-a",
		pr_number: 128,
		pr_url: "https://github.com/org/service-a/pull/128",
		branch: "dev",
		decision: "changes_requested",
		linked_issue: "#412",
		blocker_count: 2,
		summary: "Missing <balance> check & enforcement.",
		timestamp: "2026-12-19T16:30:00Z",
	};

	it("formats Slack Block Kit, escaped Telegram HTML, and Google Chat Cards v2", () => {
		const slack = formatSlackPayload(sampleEvent);
		expect(Array.isArray(slack.blocks)).toBe(true);

		const tg = formatTelegramMessage(sampleEvent);
		expect(tg).toContain("&lt;balance&gt;");
		expect(tg).toContain("&amp;");
		expect(escapeHtml("<script>")).toBe("&lt;script&gt;");

		const gchat = formatGoogleChatPayload(sampleEvent);
		expect(Array.isArray(gchat.cardsV2)).toBe(true);
	});
});

describe("finding markdown formatting", () => {
	it("formats warnings as GitHub Alerts with humanized source, file:line, fix, and collapsed evidence", () => {
		const md = formatFindingMarkdown({
			fingerprint: "tooltip-size",
			source: "code_quality",
			severity: "warning",
			file_path: "test/touch_target_and_text_scaling_test.dart",
			line: 58,
			side: "RIGHT",
			title: "Tooltip size is not the 48dp tap target",
			description: "Line one.\nLine two.",
			evidence: "Asserted via getSize on a tooltip finder at line 58.",
			suggested_fix: "Measure the enclosing IconButton instead.",
			inlineValid: true,
		});

		expect(md).toContain("> [!WARNING]");
		expect(md).toContain("> **Tooltip size is not the 48dp tap target** · `Code Quality`");
		expect(md).toContain("> `test/touch_target_and_text_scaling_test.dart:58`");
		expect(md).toContain("> Line one.\n> Line two.");
		expect(md).toContain("**Suggested fix:** Measure the enclosing IconButton instead.");
		expect(md).toContain("<details>\n<summary><sub>Evidence</sub></summary>");
		expect(md).toContain("<sub>Asserted via getSize on a tooltip finder at line 58.</sub>");
	});

	it("formats blockers as CAUTION and preserves GitHub suggestion blocks", () => {
		const md = formatFindingMarkdown({
			fingerprint: "auth-bypass",
			source: "security",
			severity: "blocker",
			file_path: "src/auth.ts",
			line: 42,
			side: "RIGHT",
			title: "Missing auth check",
			description: "Endpoint allows unauthenticated access.",
			evidence: "",
			suggested_fix: "```suggestion\nrequireAuth(req);\n```",
			inlineValid: true,
		});

		expect(md).toContain("> [!CAUTION]");
		expect(md).toContain("`Security`");
		expect(md).toContain("> `src/auth.ts:42`");
		expect(md).toContain("**Suggested fix:**\n```suggestion\nrequireAuth(req);\n```");
		expect(md).not.toContain("<details>");
	});

	it("retries once locally on invalid reviewer JSON and splits fast/deep token usage", async () => {
		let calls = 0;
		const mockLlm = {
			completeJson: async () => {
				calls++;
				if (calls === 1) {
					return { text: "{truncated", model: "kimi", inputTokens: 1000, outputTokens: 200 };
				}
				return {
					text: JSON.stringify({
						verdict: "approved",
						summary_md: "Looks good.",
						implemented_correctly: [],
						findings: [],
						resolved_finding_ids: [],
						cross_repo_notes: [],
					}),
					model: "kimi",
					inputTokens: 1000,
					outputTokens: 150,
				};
			},
		};

		const res = await runReviewerOnBundle({
			repo: {
				id: "r1",
				provider: "github",
				fullName: "org/app",
				installationId: "1",
				credentialsEnc: null,
				watchedBranches: ["dev"],
				ignoredPaths: [],
				policyInstructions: "",
				requireLinkedIssue: false,
				defaultModelProfile: "deep",
			},
			pr: {
				provider: "github",
				repoFullName: "org/app",
				number: 1,
				title: "Test",
				body: "",
				author: "dev",
				sourceBranch: "feat/1",
				targetBranch: "dev",
				baseSha: "a",
				headSha: "b",
				isDraft: false,
				url: "https://github.com/org/app/pull/1",
			},
			bundle: {
				id: "bundle-1",
				label: "src",
				files: [
					{
						path: "src/a.ts",
						status: "modified",
						patch: "@@ -1 +1 @@\n+x",
						additions: 1,
						deletions: 0,
					},
				],
				estimatedTokens: 50,
				isHighRisk: false,
			},
			context: {
				linkedIssues: [],
				kbChunks: [],
				policyInstructions: "",
				priorFindings: [],
				crossRepoHints: [],
				ciStatus: { state: "success", checks: [] },
			},
			isDelta: false,
			llm: mockLlm,
		});

		expect(calls).toBe(2);
		expect(res.deepInputTokens).toBe(2000);
		expect(res.deepOutputTokens).toBe(350);
		expect(res.fastOutputTokens).toBe(0);
	});

	it("retries once with higher maxTokens when finishReason is length and throws if still truncated", async () => {
		const capturedMaxTokens: (number | undefined)[] = [];
		const baseParams = {
			repo: {
				id: "r1",
				provider: "github" as const,
				fullName: "org/app",
				installationId: "1",
				credentialsEnc: null,
				watchedBranches: ["dev"],
				ignoredPaths: [],
				policyInstructions: "",
				requireLinkedIssue: false,
				defaultModelProfile: "deep" as const,
			},
			pr: {
				provider: "github" as const,
				repoFullName: "org/app",
				number: 49,
				title: "Footer card",
				body: "",
				author: "dev",
				sourceBranch: "feat/49",
				targetBranch: "dev",
				baseSha: "a",
				headSha: "b",
				isDraft: false,
				url: "https://github.com/org/app/pull/49",
			},
			bundle: {
				id: "bundle-1",
				label: "src",
				files: [
					{
						path: "src/a.ts",
						status: "modified" as const,
						patch: "@@ -1 +1 @@\n+x",
						additions: 1,
						deletions: 0,
					},
				],
				estimatedTokens: 50,
				isHighRisk: false,
			},
			context: {
				linkedIssues: [],
				kbChunks: [],
				policyInstructions: "",
				priorFindings: [],
				crossRepoHints: [],
				ciStatus: { state: "success" as const, checks: [] },
			},
			isDelta: false,
		};

		let callCount = 0;
		const recoveringLlm = {
			completeJson: async (req: { maxTokens?: number }) => {
				capturedMaxTokens.push(req.maxTokens);
				callCount++;
				if (callCount === 1) {
					return {
						text: JSON.stringify({
							verdict: "approved",
							summary_md: "The entry points are not verifiable from",
						}),
						model: "kimi",
						inputTokens: 1000,
						outputTokens: 1800,
						finishReason: "length",
					};
				}
				return {
					text: JSON.stringify({
						verdict: "changes_requested",
						summary_md: "Missing entry point.",
						implemented_correctly: [],
						findings: [],
						resolved_finding_ids: [],
						cross_repo_notes: [],
					}),
					model: "kimi",
					inputTokens: 1000,
					outputTokens: 300,
					finishReason: "stop",
				};
			},
		};

		const recovered = await runReviewerOnBundle({ ...baseParams, llm: recoveringLlm });
		expect(callCount).toBe(2);
		expect(capturedMaxTokens[0]).toBeUndefined();
		expect(capturedMaxTokens[1]).toBe(3600);
		expect(recovered.output.summary_md).toBe("Missing entry point.");

		const alwaysTruncatedLlm = {
			completeJson: async () => ({
				text: JSON.stringify({
					verdict: "approved",
					summary_md: "Cut off mid",
				}),
				model: "kimi",
				inputTokens: 1000,
				outputTokens: 1800,
				finishReason: "length",
			}),
		};

		await expect(runReviewerOnBundle({ ...baseParams, llm: alwaysTruncatedLlm })).rejects.toThrow(
			/truncated/i,
		);
	});
});

describe("multi-repo knowledge base sharing", () => {
	it("normalizes and deduplicates legacy repoId with repoIds", () => {
		expect(normalizeRepoIds("repo-a", ["repo-b", "repo-a", " ", "repo-c"])).toEqual([
			"repo-b",
			"repo-a",
			"repo-c",
		]);
		expect(normalizeRepoIds(null, [])).toEqual([]);
		expect(normalizeRepoIds("repo-only", undefined)).toEqual(["repo-only"]);
	});

	it("scopes KB retrieval queries across org, legacy repo_id, and kb_document_repos", async () => {
		const capturedQueries: string[] = [];
		const executeSpy = vi.spyOn(db, "execute").mockImplementation(async (query: any) => {
			const chunks: string[] = [];
			const collect = (node: any) => {
				if (!node) return;
				if (typeof node === "string") {
					chunks.push(node);
					return;
				}
				if (Array.isArray(node.value)) {
					chunks.push(...node.value.map(String));
				}
				if (Array.isArray(node.queryChunks)) {
					for (const q of node.queryChunks) collect(q);
				}
			};
			collect(query);
			capturedQueries.push(chunks.join(" "));

			if (capturedQueries.length === 1) {
				return { rows: [{ "?column?": 1 }] } as any;
			}
			return {
				rows: [
					{
						chunk_id: "c1",
						doc_id: "d1",
						title: "Shared Auth Spec",
						category: "architecture",
						scope: "service",
						heading_or_page: "Tokens",
						content: "Verify JWT signature",
						score: 1.0,
					},
				],
			} as any;
		});

		try {
			const results = await retrieveActiveKbChunks({
				queryText: "auth token",
				repoId: "11111111-1111-1111-1111-111111111111",
				limit: 5,
			});

			expect(results).toHaveLength(1);
			expect(results[0].title).toBe("Shared Auth Spec");
			expect(capturedQueries.length).toBeGreaterThanOrEqual(2);
			for (const q of capturedQueries) {
				expect(q).toContain("kb_document_repos");
				expect(q).toContain("d.scope = 'org'");
				expect(q).toContain("d.repo_id =");
			}
		} finally {
			executeSpy.mockRestore();
		}
	});
});
