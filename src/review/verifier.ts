import { z } from "zod";
import type { CiStatus, FileDiff } from "../integrations/git/types.js";
import { extractJsonObject } from "../integrations/llm/json.js";
import type { LlmPort } from "../integrations/llm/types.js";
import type { GroundedContext } from "./grounder.js";
import { VERIFIER_SYSTEM_PROMPT } from "./prompts.js";
import type { ReviewFindingDraft } from "./reviewer.js";

export interface ValidHunkLines {
	right: Set<number>;
	left: Set<number>;
}

/**
 * Parses unified diff hunks into valid RIGHT (new file) and LEFT (old file) line numbers.
 */
export function parseValidHunkLines(patch: string): ValidHunkLines {
	const right = new Set<number>();
	const left = new Set<number>();
	const lines = patch.split(/\r?\n/);

	let oldLine = 0;
	let newLine = 0;
	let inHunk = false;

	for (const line of lines) {
		const hunkHeader = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
		if (hunkHeader) {
			oldLine = Number(hunkHeader[1]);
			newLine = Number(hunkHeader[2]);
			inHunk = true;
			continue;
		}
		if (!inHunk) continue;

		if (line.startsWith("+")) {
			right.add(newLine++);
		} else if (line.startsWith("-")) {
			left.add(oldLine++);
		} else if (line.startsWith(" ")) {
			left.add(oldLine++);
			right.add(newLine++);
		}
	}

	return { right, left };
}

export function buildValidLineMap(files: FileDiff[]): Map<string, ValidHunkLines> {
	const map = new Map<string, ValidHunkLines>();
	for (const file of files) {
		map.set(file.path, parseValidHunkLines(file.patch));
	}
	return map;
}

export interface VerifiedFinding extends ReviewFindingDraft {
	inlineValid: boolean;
}

/**
 * Deterministically validates inline comment coordinates against parsed diff hunks.
 * Snaps to the nearest valid line within 3 lines; otherwise marks inlineValid=false
 * so the finding is placed in the top-level review body instead of failing GitHub's API.
 */
export function validateFindingCoordinates(
	findings: ReviewFindingDraft[],
	validLineMap: Map<string, ValidHunkLines>,
): VerifiedFinding[] {
	return findings.map((f) => {
		if (!f.file_path || !f.line) {
			return { ...f, inlineValid: false };
		}
		const fileLines = validLineMap.get(f.file_path);
		if (!fileLines) {
			return { ...f, inlineValid: false };
		}
		const set = f.side === "LEFT" ? fileLines.left : fileLines.right;
		if (set.has(f.line)) {
			return { ...f, inlineValid: true };
		}

		// Attempt snap within 3 lines
		let nearest: number | null = null;
		let bestDist = Infinity;
		for (const candidate of set) {
			const dist = Math.abs(candidate - f.line);
			if (dist <= 3 && dist < bestDist) {
				bestDist = dist;
				nearest = candidate;
			}
		}

		if (nearest !== null) {
			return { ...f, line: nearest, inlineValid: true };
		}

		return { ...f, inlineValid: false };
	});
}

export function deduplicateFindings(
	findings: VerifiedFinding[],
	priorFindings: { fingerprint: string; status: string }[],
): VerifiedFinding[] {
	const suppressed = new Set(
		priorFindings
			.filter((p) => ["resolved", "withdrawn", "overridden_by_admin"].includes(p.status))
			.map((p) => p.fingerprint),
	);
	const seen = new Set<string>();
	const result: VerifiedFinding[] = [];
	for (const f of findings) {
		if (suppressed.has(f.fingerprint)) continue;
		if (seen.has(f.fingerprint)) continue;
		seen.add(f.fingerprint);
		result.push(f);
	}
	return result;
}

const verifierOutputSchema = z.object({
	decisions: z.array(
		z.object({
			fingerprint: z.string(),
			action: z.enum(["keep", "downgrade", "drop"]),
			new_severity: z.enum(["blocker", "warning", "suggestion"]),
			reason: z.string(),
		}),
	),
});

function shouldVerifyCandidate(f: VerifiedFinding): boolean {
	if (f.severity === "blocker") return true;
	return f.severity === "warning" && (f.source === "issue_ac" || f.source === "kb_policy");
}

export async function runBlockerEvidenceGate(params: {
	findings: VerifiedFinding[];
	files: FileDiff[];
	allPrFiles?: FileDiff[];
	context: GroundedContext;
	llm: LlmPort;
	onUsage?: (usage: { inputTokens: number; outputTokens: number }) => void;
}): Promise<VerifiedFinding[]> {
	const candidates = params.findings.filter(shouldVerifyCandidate);
	if (candidates.length === 0) return params.findings;

	const patchByPath = new Map(params.files.map((f) => [f.path, f.patch]));
	const candidatePayloads = candidates.map((b) => ({
		fingerprint: b.fingerprint,
		source: b.source,
		severity: b.severity,
		file_path: b.file_path,
		line: b.line,
		title: b.title,
		description: b.description,
		evidence: b.evidence,
		diff_hunk: b.file_path ? (patchByPath.get(b.file_path) ?? "").slice(0, 4000) : "",
	}));

	const manifestSource =
		params.allPrFiles && params.allPrFiles.length > 0 ? params.allPrFiles : params.files;

	const userPrompt = JSON.stringify(
		{
			candidate_findings: candidatePayloads,
			pr_file_manifest: manifestSource.map((f) => ({
				path: f.path,
				status: f.status,
				additions: f.additions,
				deletions: f.deletions,
				patch_omitted: Boolean(
					f.patchOmitted || (!f.patch && (f.additions > 0 || f.deletions > 0)),
				),
			})),
			linked_issues: params.context.linkedIssues.map((i) => ({
				id: i.id,
				title: i.title,
				acceptance_criteria: i.acceptance_criteria,
				scope_exclusions: i.scope_exclusions,
			})),
			active_kb_snippets: params.context.kbChunks.map((k) => ({
				title: k.title,
				heading: k.headingOrPage,
				content: k.content.slice(0, 800),
			})),
		},
		null,
		2,
	);

	try {
		const res = await params.llm.completeJson({
			profile: "fast",
			systemPrompt: VERIFIER_SYSTEM_PROMPT,
			userPrompt,
			maxTokens: 600,
			temperature: 0.0,
		});
		params.onUsage?.({ inputTokens: res.inputTokens, outputTokens: res.outputTokens });
		const parsed = verifierOutputSchema.parse(JSON.parse(extractJsonObject(res.text)));
		const decisionMap = new Map(parsed.decisions.map((d) => [d.fingerprint, d]));

		return params.findings.flatMap((f) => {
			if (!shouldVerifyCandidate(f)) return [f];
			const decision = decisionMap.get(f.fingerprint);
			if (!decision || decision.action === "keep") return [f];
			if (decision.action === "drop") return [];
			return [{ ...f, severity: decision.new_severity }];
		});
	} catch {
		// Fail open on verifier JSON/network glitch so real blockers aren't silently lost
		return params.findings;
	}
}

export function reconcileVerdict(params: {
	findings: VerifiedFinding[];
	ciStatus: CiStatus;
	hasMissingIssue?: boolean;
	hasFailedBundles?: boolean;
}): "approved" | "changes_requested" | "requires_verification" {
	if (params.hasMissingIssue) return "requires_verification";
	if (params.findings.some((f) => f.severity === "blocker")) return "changes_requested";
	if (params.hasFailedBundles) return "requires_verification";
	if (params.findings.some((f) => f.source === "cross_repo")) return "requires_verification";
	if (params.ciStatus.state === "failure") return "requires_verification";
	return "approved";
}
