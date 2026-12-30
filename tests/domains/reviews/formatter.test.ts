import { describe, expect, it } from "vitest";
import {
	formatFindingMarkdown,
	formatSummaryMarkdown,
} from "../../../src/domains/reviews/index.js";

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

	it("uses custom appName in summary footer and defaults to PR Review Bot", () => {
		const defaultSummary = formatSummaryMarkdown({
			verdict: "approved",
			summaries: ["Looks good."],
			implemented: [],
			nonInlineFindings: [],
			crossRepoNotes: [],
			linkedIssueIds: [],
		});
		expect(defaultSummary).toContain("*Reviewed by PR Review Bot —");

		const customSummary = formatSummaryMarkdown({
			verdict: "approved",
			summaries: ["Looks good."],
			implemented: [],
			nonInlineFindings: [],
			crossRepoNotes: [],
			linkedIssueIds: [],
			appName: "Acme Review Bot",
		});
		expect(customSummary).toContain("*Reviewed by Acme Review Bot —");
	});
});
