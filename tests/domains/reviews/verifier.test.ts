import { describe, expect, it } from "vitest";
import {
	buildValidLineMap,
	deduplicateFindings,
	parseValidHunkLines,
	reconcileVerdict,
	runBlockerEvidenceGate,
	validateFindingCoordinates,
} from "../../../src/domains/reviews/index.js";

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
