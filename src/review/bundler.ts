import path from "node:path";
import type { FileDiff } from "../integrations/git/types.js";

export interface ReviewBundle {
	id: string;
	label: string;
	files: FileDiff[];
	estimatedTokens: number;
	isHighRisk: boolean;
}

const HIGH_RISK_RE =
	/(?:^|\/)(auth|payment|payments|billing|entitlement|migration|migrations|policy|gateway|security|crypto|webhook)/i;

export function estimateTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

export function isHighRiskPath(filePath: string): boolean {
	return HIGH_RISK_RE.test(filePath);
}

function normalizePairStem(filePath: string): string {
	const base = path.basename(filePath);
	const stem = base
		.replace(/(_test|_spec|\.(test|spec))\.(ts|tsx|js|jsx|py|go|dart|rs|kt|java|swift|rb)$/i, "")
		.replace(/\.(ts|tsx|js|jsx|py|go|dart|rs|kt|java|swift|rb)$/i, "");
	const dir = path.dirname(filePath).replace(/\/(__tests__|tests|test)$/i, "");
	return `${dir}/${stem}`.toLowerCase();
}

function directoryBucket(filePath: string): string {
	const parts = filePath.split("/");
	if (parts.length <= 2) return parts[0] ?? "root";
	return parts.slice(0, 2).join("/");
}

export function bundleChangedFiles(
	files: FileDiff[],
	opts?: { maxTokensPerBundle?: number },
): ReviewBundle[] {
	const maxTokens = opts?.maxTokensPerBundle ?? 14000;

	// Group files by test+source stem first, then by top-level 2-segment directory prefix
	const stemToGroup = new Map<string, string>();
	const groups = new Map<string, FileDiff[]>();

	for (const file of files) {
		const stem = normalizePairStem(file.path);
		const dir = directoryBucket(file.path);
		const groupKey = stemToGroup.get(stem) ?? dir;
		stemToGroup.set(stem, groupKey);

		const existing = groups.get(groupKey) ?? [];
		existing.push(file);
		groups.set(groupKey, existing);
	}

	const rawChunks: { label: string; files: FileDiff[]; tokens: number; isHighRisk: boolean }[] = [];

	for (const [label, groupFiles] of groups.entries()) {
		let currentFiles: FileDiff[] = [];
		let currentTokens = 0;

		const flush = () => {
			if (currentFiles.length === 0) return;
			rawChunks.push({
				label,
				files: currentFiles,
				tokens: currentTokens,
				isHighRisk: currentFiles.some((f) => isHighRiskPath(f.path)),
			});
			currentFiles = [];
			currentTokens = 0;
		};

		for (const file of groupFiles) {
			const fileTokens = estimateTokens(file.patch) + 40;
			if (currentFiles.length > 0 && currentTokens + fileTokens > maxTokens) {
				flush();
			}
			currentFiles.push(file);
			currentTokens += fileTokens;
		}
		flush();
	}

	// Pack small same-risk chunks together to minimize per-bundle LLM calls and output tokens
	const packed: ReviewBundle[] = [];
	let bundleSeq = 1;

	for (const riskTier of [true, false]) {
		const tierChunks = rawChunks
			.filter((c) => c.isHighRisk === riskTier)
			.sort((a, b) => b.tokens - a.tokens);

		const bins: { labels: Set<string>; files: FileDiff[]; tokens: number }[] = [];
		for (const chunk of tierChunks) {
			const targetBin = bins.find((b) => b.tokens + chunk.tokens <= maxTokens);
			if (targetBin) {
				targetBin.labels.add(chunk.label);
				targetBin.files.push(...chunk.files);
				targetBin.tokens += chunk.tokens;
			} else {
				bins.push({
					labels: new Set([chunk.label]),
					files: [...chunk.files],
					tokens: chunk.tokens,
				});
			}
		}

		for (const bin of bins) {
			packed.push({
				id: `bundle-${bundleSeq++}`,
				label: [...bin.labels].join(", "),
				files: bin.files,
				estimatedTokens: bin.tokens,
				isHighRisk: riskTier,
			});
		}
	}

	// Prioritize high-risk bundles first
	return packed.sort((a, b) => {
		if (a.isHighRisk !== b.isHighRisk) return a.isHighRisk ? -1 : 1;
		return b.estimatedTokens - a.estimatedTokens;
	});
}
