import { describe, expect, it } from "vitest";
import {
	filterDiffs,
	filterIgnoredFiles,
	matchesAnyGlob,
} from "../../../src/domains/reviews/index.js";

describe("rule-gate service", () => {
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

	it("keeps patch-omitted files in filterIgnoredFiles", () => {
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
	});
});
