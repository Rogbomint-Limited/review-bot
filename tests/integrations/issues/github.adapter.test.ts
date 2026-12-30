import { describe, expect, it } from "vitest";
import {
	extractGithubIssueRefs,
	parseIssueSections,
} from "../../../src/integrations/issues/github.adapter.js";

describe("GitHub issue parsing", () => {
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
