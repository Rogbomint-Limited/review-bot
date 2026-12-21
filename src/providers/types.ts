export type GitProviderType = 'github' | 'gitlab' | 'bitbucket';

export interface RepoConfig {
  id: string;
  provider: GitProviderType;
  fullName: string;
  installationId: string | null;
  credentialsEnc: string | null;
  watchedBranches: string[];
  ignoredPaths: string[];
  policyInstructions: string;
  requireLinkedIssue: boolean;
  defaultModelProfile: 'fast' | 'deep';
}

export interface ChangeRequest {
  provider: GitProviderType;
  repoFullName: string;
  number: number;
  title: string;
  body: string;
  author: string;
  sourceBranch: string;
  targetBranch: string;
  baseSha: string;
  headSha: string;
  isDraft: boolean;
  url: string;
}

export interface FileDiff {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  patch: string;
  additions: number;
  deletions: number;
}

export interface CiStatus {
  state: 'success' | 'failure' | 'pending' | 'neutral' | 'unknown';
  checks: { name: string; status: string; conclusion: string | null }[];
}

export interface ReviewCommentInput {
  fingerprint: string;
  path: string;
  line: number;
  side: 'RIGHT' | 'LEFT';
  body: string;
}

export interface PublishReviewPayload {
  event: 'COMMENT' | 'REQUEST_CHANGES' | 'APPROVE';
  body: string;
  comments: ReviewCommentInput[];
}

export interface GitProvider {
  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: Buffer): boolean;
  getChangeRequest(repo: RepoConfig, prNumber: number): Promise<ChangeRequest>;
  getDiff(repo: RepoConfig, baseSha: string, headSha: string): Promise<FileDiff[]>;
  getFileAtRef(repo: RepoConfig, path: string, ref: string): Promise<string | null>;
  getCiStatus(repo: RepoConfig, headSha: string): Promise<CiStatus>;
  getRecentPrComments(repo: RepoConfig, prNumber: number): Promise<{ author: string; body: string }[]>;
  publishReview(
    repo: RepoConfig,
    prNumber: number,
    headSha: string,
    payload: PublishReviewPayload,
  ): Promise<{ reviewId: string; threadMap: Record<string, string> }>;
  replyToThread(repo: RepoConfig, prNumber: number, threadId: string | null, body: string): Promise<void>;
}
