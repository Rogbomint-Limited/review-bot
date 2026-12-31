import { describe, expect, it } from "vitest";
import {
	buildReviewerUserPrompt,
	runReviewerOnBundle,
} from "../../../src/domains/reviews/index.js";

describe("reviewer service", () => {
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

	it("allows truncation retry maxTokens above 4096 up to 8192", async () => {
		const origFastMax = process.env.LLM_FAST_MAX_OUTPUT_TOKENS;
		process.env.LLM_FAST_MAX_OUTPUT_TOKENS = "3000";
		const { resetEnvCache } = await import("../../../src/config/env.js");
		resetEnvCache();

		try {
			const capturedMaxTokens: (number | undefined)[] = [];
			let calls = 0;
			const llm = {
				completeJson: async (req: { maxTokens?: number }) => {
					capturedMaxTokens.push(req.maxTokens);
					calls++;
					if (calls === 1) {
						return {
							text: "{}",
							model: "anthropic/claude-haiku-5.5",
							inputTokens: 1000,
							outputTokens: 3000,
							finishReason: "length",
						};
					}
					return {
						text: JSON.stringify({
							verdict: "approved",
							summary_md: "Ok.",
							implemented_correctly: [],
							findings: [],
							resolved_finding_ids: [],
							cross_repo_notes: [],
						}),
						model: "anthropic/claude-haiku-5.5",
						inputTokens: 1000,
						outputTokens: 200,
						finishReason: "stop",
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
					defaultModelProfile: "fast",
				},
				pr: {
					provider: "github",
					repoFullName: "org/app",
					number: 1,
					title: "Infra",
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
					label: "infra",
					files: [
						{
							path: "roles/main.yml",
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
				llm,
			});

			expect(calls).toBe(2);
			expect(capturedMaxTokens).toEqual([undefined, 6000]);
			expect(res.output.verdict).toBe("approved");
		} finally {
			if (origFastMax === undefined) {
				delete process.env.LLM_FAST_MAX_OUTPUT_TOKENS;
			} else {
				process.env.LLM_FAST_MAX_OUTPUT_TOKENS = origFastMax;
			}
			resetEnvCache();
		}
	});
});
