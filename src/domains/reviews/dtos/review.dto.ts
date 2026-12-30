import type { PrStateRow, ReviewFindingRow } from "../schema.js";

export interface ReviewRunDto {
	headSha: string | null;
	isDelta: boolean;
	modelProfile: "fast" | "deep" | null;
	verdict: string | null;
	bundleCount: number | null;
	failedBundles: number | null;
	blockerCount: number | null;
	totalInputTokens: number | null;
	totalOutputTokens: number | null;
	createdAt: Date;
}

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
	modelProfilesUsed: ("fast" | "deep")[];
	reviewRuns: ReviewRunDto[];
	summaryMd: string;
	updatedAt: Date;
	openBlockers: number;
	findings: ReviewFindingRow[];
}

export interface OverrideResponseDto {
	ok: true;
	decision: PrStateRow["latestDecision"];
}
