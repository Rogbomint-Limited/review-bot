import type {
	ChangeRequest,
	FileDiff,
	GitProvider,
	RepoConfig,
} from "../integrations/git/types.js";
import type { IssueProvider, LinkedIssue } from "../integrations/issues/types.js";

export function globToRegex(glob: string): RegExp {
	const escaped = glob
		.replace(/[.+^${}()|[\]\\]/g, "\\$&")
		.replace(/\*\*\//g, "___DOUBLE_STAR_SLASH___")
		.replace(/\*\*/g, "___DOUBLE_STAR___")
		.replace(/\*/g, "[^/]*")
		.replace(/\?/g, ".")
		.replace(/___DOUBLE_STAR_SLASH___/g, "(?:.*/)?")
		.replace(/___DOUBLE_STAR___/g, ".*");
	return new RegExp(`^${escaped}$`);
}

export function matchesAnyGlob(value: string, patterns: string[]): boolean {
	return patterns.some((pattern) => {
		const trimmed = pattern.trim();
		if (!trimmed) return false;
		if (trimmed === value) return true;
		return globToRegex(trimmed).test(value);
	});
}

const DEFAULT_LOCKFILES = [
	"package-lock.json",
	"pnpm-lock.yaml",
	"yarn.lock",
	"Cargo.lock",
	"poetry.lock",
	"Gemfile.lock",
	"go.sum",
];

export function filterIgnoredFiles(files: FileDiff[], ignoredPaths: string[]): FileDiff[] {
	return files.filter((file) => {
		const base = file.path.split("/").pop() ?? file.path;
		if (DEFAULT_LOCKFILES.includes(base)) return false;
		if (matchesAnyGlob(file.path, ignoredPaths)) return false;
		return true;
	});
}

export function filterDiffs(files: FileDiff[], ignoredPaths: string[]): FileDiff[] {
	return filterIgnoredFiles(files, ignoredPaths).filter((file) => {
		// Skip binary or empty patches from diff bundling
		if (!file.patch || file.patch.trim().length === 0) return false;
		return true;
	});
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

export async function runRuleGate(params: {
	repo: RepoConfig;
	pr: ChangeRequest;
	lastReviewedSha: string | null;
	manual?: boolean;
	gitProvider: GitProvider;
	issueProvider: IssueProvider;
}): Promise<RuleGateResult> {
	const { repo, pr, lastReviewedSha, manual, gitProvider, issueProvider } = params;

	if (!manual && !matchesAnyGlob(pr.targetBranch, repo.watchedBranches)) {
		return { proceed: false, reason: "branch_unmatched" };
	}

	if (pr.isDraft && !manual) {
		return { proceed: false, reason: "draft_pr" };
	}

	let isDelta = false;
	let baseRef = pr.baseSha;
	let rawFiles: FileDiff[];

	if (lastReviewedSha && lastReviewedSha !== pr.headSha && !manual) {
		try {
			rawFiles = await gitProvider.getDiff(repo, lastReviewedSha, pr.headSha);
			isDelta = true;
			baseRef = lastReviewedSha;
		} catch {
			// Fallback on force-push / missing commit
			rawFiles = await gitProvider.getDiff(repo, pr.baseSha, pr.headSha);
			isDelta = false;
			baseRef = pr.baseSha;
		}
	} else {
		rawFiles = await gitProvider.getDiff(repo, pr.baseSha, pr.headSha);
	}

	const files = filterDiffs(rawFiles, repo.ignoredPaths);
	if (files.length === 0) {
		return { proceed: false, reason: "no_reviewable_files" };
	}

	let fullPrRawFiles = rawFiles;
	if (isDelta) {
		try {
			fullPrRawFiles = await gitProvider.getDiff(repo, pr.baseSha, pr.headSha);
		} catch {
			fullPrRawFiles = rawFiles;
		}
	}
	const allPrFiles = filterIgnoredFiles(fullPrRawFiles, repo.ignoredPaths);

	const comments = await gitProvider.getRecentPrComments(repo, pr.number);
	const searchCorpus = [pr.title, pr.body, pr.sourceBranch, ...comments.map((c) => c.body)].join(
		"\n",
	);
	const refs = issueProvider.extractIssueRefs(searchCorpus, repo.fullName);

	const linkedIssues: LinkedIssue[] = [];
	for (const ref of refs.slice(0, 5)) {
		const issue = await issueProvider.getIssue(repo, ref.repoFullName, ref.issueNumber);
		if (issue) {
			linkedIssues.push(issue);
		}
	}

	if (repo.requireLinkedIssue && linkedIssues.length === 0) {
		return {
			proceed: false,
			reason: "missing_linked_issue",
			isDelta,
			files,
			linkedIssues: [],
		};
	}

	return { proceed: true, isDelta, baseRef, files, allPrFiles, linkedIssues };
}
