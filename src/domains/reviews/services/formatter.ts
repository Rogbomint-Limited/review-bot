import { getEnv } from "../../../config/env.js";
import type { ReviewVerdict } from "../types/review.types.js";
import type { VerifiedFinding } from "../validators/review.validator.js";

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

export function formatSummaryMarkdown(params: {
	verdict: ReviewVerdict;
	summaries: string[];
	implemented: string[];
	nonInlineFindings: VerifiedFinding[];
	crossRepoNotes: string[];
	linkedIssueIds: string[];
	failedBundles?: number;
	appName?: string;
}): string {
	const headingMap: Record<ReviewVerdict, string> = {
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

	const appName = params.appName?.trim() || getEnv().APP_NAME;
	parts.push(`---\n*Reviewed by ${appName} — human reviewers retain final merge authority.*`);
	return parts.join("\n\n");
}
