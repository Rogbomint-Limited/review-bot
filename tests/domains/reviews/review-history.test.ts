import { describe, expect, it } from "vitest";
import { buildReviewHistoryFromLogs } from "../../../src/domains/reviews/index.js";

describe("buildReviewHistoryFromLogs", () => {
	it("preserves both deep and fast profiles across multiple review runs in chronological order", () => {
		const repoId = "11111111-1111-1111-1111-111111111111";
		const history = buildReviewHistoryFromLogs([
			{
				repoId,
				prNumber: 42,
				createdAt: new Date("2026-12-30T12:00:00Z"),
				details: {
					headSha: "bbbbbbbbbbbb",
					isDelta: true,
					modelProfile: "fast",
					verdict: "approved",
					bundleCount: 1,
					failedBundles: 0,
					blockerCount: 0,
					tokenUsage: { totalInputTokens: 1200, totalOutputTokens: 150 },
				},
			},
			{
				repoId,
				prNumber: 42,
				createdAt: new Date("2026-12-30T10:00:00Z"),
				details: {
					headSha: "aaaaaaaaaaaa",
					isDelta: false,
					modelProfile: "deep",
					verdict: "changes_requested",
					bundleCount: 2,
					failedBundles: 0,
					blockerCount: 1,
					tokenUsage: { totalInputTokens: 8000, totalOutputTokens: 600 },
				},
			},
		]);

		const pr42 = history.get(`${repoId}#42`);
		expect(pr42).toBeDefined();
		expect(pr42?.modelProfilesUsed).toEqual(["deep", "fast"]);
		expect(pr42?.reviewRuns).toHaveLength(2);
		expect(pr42?.reviewRuns[0]).toMatchObject({
			headSha: "bbbbbbbbbbbb",
			isDelta: true,
			modelProfile: "fast",
			verdict: "approved",
			totalInputTokens: 1200,
			totalOutputTokens: 150,
		});
		expect(pr42?.reviewRuns[1]).toMatchObject({
			headSha: "aaaaaaaaaaaa",
			isDelta: false,
			modelProfile: "deep",
			verdict: "changes_requested",
		});
	});
});
