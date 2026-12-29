import { describe, expect, it } from "vitest";
import { bundleChangedFiles } from "../../../src/domains/reviews/index.js";

describe("bundler service", () => {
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

	it("pairs _test.dart files with source files", () => {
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
