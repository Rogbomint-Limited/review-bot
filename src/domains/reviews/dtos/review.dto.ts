import type { PrStateRow, ReviewFindingRow } from "../schema.js";

export interface PrListItemDto {
	id: string;
	repoId: string;
	repoFullName: string;
	prNumber: number;
	title: string;
	author: string;
	prUrl: string;
	targetBranch: string;
	headSha: string;
	lastReviewedSha: string | null;
	linkedIssues: PrStateRow["linkedIssues"];
	latestDecision: PrStateRow["latestDecision"];
	ciState: string | null;
	modelProfile: PrStateRow["modelProfile"];
	summaryMd: string;
	updatedAt: Date;
	openBlockers: number;
	findings: ReviewFindingRow[];
}

export interface OverrideResponseDto {
	ok: true;
	decision: PrStateRow["latestDecision"];
}
