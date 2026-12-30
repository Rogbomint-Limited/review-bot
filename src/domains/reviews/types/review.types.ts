import type { CiStatus, FileDiff } from "../../../integrations/git/types.js";
import type { LinkedIssue } from "../../../integrations/issues/types.js";
import type { RetrievedKbChunk } from "../../knowledge-base/index.js";

export type { PrStateRow, ReviewFindingRow, StoredLinkedIssue } from "../schema.js";

export interface ReviewBundle {
	id: string;
	label: string;
	files: FileDiff[];
	estimatedTokens: number;
	isHighRisk: boolean;
}

export interface CrossRepoHint {
	targetRepoFullName: string;
	relationship: string;
	contractHint: string;
	snippet: string | null;
}

export interface GroundedContext {
	linkedIssues: LinkedIssue[];
	kbChunks: RetrievedKbChunk[];
	policyInstructions: string;
	priorFindings: {
		id: string;
		fingerprint: string;
		status: string;
		severity: string;
		filePath: string | null;
		line: number | null;
		title: string;
	}[];
	crossRepoHints: CrossRepoHint[];
	ciStatus: CiStatus;
}

export interface ValidHunkLines {
	right: Set<number>;
	left: Set<number>;
}

export type RuleGateResult =
	| {
			proceed: false;
			reason: "branch_unmatched" | "draft_pr" | "no_reviewable_files";
	  }
	| {
			proceed: false;
			reason: "missing_linked_issue";
			isDelta: boolean;
			files: FileDiff[];
			linkedIssues: LinkedIssue[];
	  }
	| {
			proceed: true;
			isDelta: boolean;
			baseRef: string;
			files: FileDiff[];
			allPrFiles: FileDiff[];
			linkedIssues: LinkedIssue[];
	  };

export type ReviewVerdict = "approved" | "changes_requested" | "requires_verification";
