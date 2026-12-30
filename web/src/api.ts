export interface AdminUser {
	id: string;
	email: string;
	name: string;
	provider: "oidc" | "github" | "token";
	avatarUrl?: string;
}

export interface AuthProviders {
	oidc: boolean;
	github: boolean;
	tokenEnabled: boolean;
	appName?: string;
}

export interface RepoItem {
	id: string;
	provider: "github" | "gitlab" | "bitbucket";
	fullName: string;
	installationId: string | null;
	hasCredentials: boolean;
	watchedBranches: string[];
	ignoredPaths: string[];
	policyInstructions: string;
	requireLinkedIssue: boolean;
	defaultModelProfile: "fast" | "deep";
	isActive: boolean;
	updatedAt: string;
}

export interface RepoDependencyItem {
	id: string;
	sourceRepoId: string;
	targetRepoId: string;
	targetFullName: string;
	relationship: string;
	contractHint: string;
}

export interface KbDocItem {
	id: string;
	scope: "org" | "repo" | "service";
	repoId: string | null;
	repoIds: string[];
	title: string;
	category: "prd" | "policy" | "architecture" | "convention" | "pricing" | "admin_note";
	status: "draft" | "active" | "retired";
	supersedesDocId: string | null;
	sourceFilename: string | null;
	chunkCount: number;
	preview: string;
	createdBy: string;
	updatedAt: string;
}

export interface WebhookItem {
	id: string;
	repoId: string | null;
	platform: "slack" | "telegram" | "google_chat";
	name: string;
	events: string[];
	isActive: boolean;
	createdAt: string;
}

export interface ReviewFindingItem {
	id: string;
	fingerprint: string;
	source: string;
	severity: "blocker" | "warning" | "suggestion";
	status: "open" | "resolved" | "withdrawn" | "overridden_by_admin";
	filePath: string | null;
	line: number | null;
	title: string;
	description: string;
	evidence: string;
	suggestedFix: string | null;
	createdAt: string;
	updatedAt: string;
}

export interface ReviewRunItem {
	headSha: string | null;
	isDelta: boolean;
	modelProfile: "fast" | "deep" | null;
	verdict: string | null;
	bundleCount: number | null;
	failedBundles: number | null;
	blockerCount: number | null;
	totalInputTokens: number | null;
	totalOutputTokens: number | null;
	createdAt: string;
}

export interface PrItem {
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
	linkedIssues: {
		id: string;
		title: string;
		url: string;
		acceptance_criteria: string[];
	}[];
	latestDecision: "approved" | "changes_requested" | "requires_verification" | "overridden";
	ciState: string | null;
	modelProfile: "fast" | "deep" | null;
	modelProfilesUsed?: ("fast" | "deep")[];
	reviewRuns?: ReviewRunItem[];
	summaryMd: string;
	openBlockers: number;
	findings: ReviewFindingItem[];
	updatedAt: string;
}

export interface AuditLogItem {
	id: string;
	actor: string;
	action: string;
	repoId: string | null;
	prNumber: number | null;
	details: Record<string, unknown>;
	createdAt: string;
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
	const res = await fetch(path, {
		credentials: "include",
		...init,
		headers: {
			...(init?.body !== undefined && !(init.body instanceof FormData)
				? { "content-type": "application/json" }
				: {}),
			...(init?.headers ?? {}),
		},
	});
	if (!res.ok) {
		const data = await res.json().catch(() => ({}));
		throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
	}
	return res.json() as Promise<T>;
}

export function formatRelativeTime(iso: string): string {
	const diffMs = Date.now() - new Date(iso).getTime();
	const mins = Math.floor(diffMs / 60000);
	if (mins < 1) return "just now";
	if (mins < 60) return `${mins}m ago`;
	const hrs = Math.floor(mins / 60);
	if (hrs < 24) return `${hrs}h ago`;
	const days = Math.floor(hrs / 24);
	return `${days}d ago`;
}
