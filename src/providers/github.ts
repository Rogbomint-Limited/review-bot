import crypto from 'node:crypto';
import { createAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/rest';
import { decryptSecret, safeEqual } from '../config/crypto.js';
import { getEnv } from '../config/env.js';
import type {
  ChangeRequest,
  CiStatus,
  FileDiff,
  GitProvider,
  PublishReviewPayload,
  RepoConfig,
} from './types.js';

function splitRepoFullName(fullName: string): { owner: string; repo: string } {
  const [owner, repo] = fullName.split('/');
  if (!owner || !repo) {
    throw new Error(`Invalid repository full name: ${fullName}`);
  }
  return { owner, repo };
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      return Array.isArray(value) ? value[0] : value;
    }
  }
  return undefined;
}

export function verifyGithubSignature(secret: string, rawBody: Buffer, signatureHeader?: string): boolean {
  if (!secret || !signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const digest = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const expected = `sha256=${digest}`;
  return safeEqual(expected, signatureHeader);
}

export class GitHubAppAdapter implements GitProvider {
  private readonly webhookSecret: string;
  private readonly appId: string;
  private readonly privateKey: string;

  constructor(opts?: { webhookSecret?: string; appId?: string; privateKey?: string }) {
    const env = getEnv();
    this.webhookSecret = opts?.webhookSecret ?? env.GITHUB_WEBHOOK_SECRET;
    this.appId = opts?.appId ?? env.GITHUB_APP_ID;
    this.privateKey =
      opts?.privateKey ??
      (env.GITHUB_PRIVATE_KEY_BASE64
        ? Buffer.from(env.GITHUB_PRIVATE_KEY_BASE64, 'base64').toString('utf8')
        : '');
  }

  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: Buffer): boolean {
    const sig = getHeader(headers, 'x-hub-signature-256');
    return verifyGithubSignature(this.webhookSecret, rawBody, sig);
  }

  protected createClient(repo: RepoConfig): Octokit {
    if (repo.credentialsEnc) {
      const decrypted = decryptSecret(repo.credentialsEnc);
      try {
        const parsed = JSON.parse(decrypted) as { token?: string };
        if (parsed.token) {
          return new Octokit({ auth: parsed.token });
        }
      } catch {
        return new Octokit({ auth: decrypted });
      }
    }

    if (this.appId && this.privateKey && repo.installationId) {
      return new Octokit({
        authStrategy: createAppAuth,
        auth: {
          appId: this.appId,
          privateKey: this.privateKey,
          installationId: Number(repo.installationId),
        },
      });
    }

    throw new Error(`No GitHub credentials configured for repository ${repo.fullName}`);
  }

  async getChangeRequest(repo: RepoConfig, prNumber: number): Promise<ChangeRequest> {
    const octokit = this.createClient(repo);
    const { owner, repo: repoName } = splitRepoFullName(repo.fullName);
    const { data } = await octokit.rest.pulls.get({ owner, repo: repoName, pull_number: prNumber });
    return {
      provider: 'github',
      repoFullName: repo.fullName,
      number: data.number,
      title: data.title,
      body: data.body ?? '',
      author: data.user?.login ?? 'unknown',
      sourceBranch: data.head.ref,
      targetBranch: data.base.ref,
      baseSha: data.base.sha,
      headSha: data.head.sha,
      isDraft: Boolean(data.draft),
      url: data.html_url,
    };
  }

  async getDiff(repo: RepoConfig, baseSha: string, headSha: string): Promise<FileDiff[]> {
    const octokit = this.createClient(repo);
    const { owner, repo: repoName } = splitRepoFullName(repo.fullName);
    const { data } = await octokit.rest.repos.compareCommitsWithBasehead({
      owner,
      repo: repoName,
      basehead: `${baseSha}...${headSha}`,
    });

    const files = data.files ?? [];
    return files.map((file) => {
      const status =
        file.status === 'added'
          ? 'added'
          : file.status === 'removed'
            ? 'deleted'
            : file.status === 'renamed'
              ? 'renamed'
              : 'modified';
      return {
        path: file.filename,
        status,
        patch: file.patch ?? '',
        additions: file.additions,
        deletions: file.deletions,
      };
    });
  }

  async getFileAtRef(repo: RepoConfig, path: string, ref: string): Promise<string | null> {
    const octokit = this.createClient(repo);
    const { owner, repo: repoName } = splitRepoFullName(repo.fullName);
    try {
      const { data } = await octokit.rest.repos.getContent({
        owner,
        repo: repoName,
        path,
        ref,
      });
      if ('content' in data && typeof data.content === 'string') {
        return Buffer.from(data.content, 'base64').toString('utf8');
      }
      return null;
    } catch {
      return null;
    }
  }

  async getCiStatus(repo: RepoConfig, headSha: string): Promise<CiStatus> {
    const octokit = this.createClient(repo);
    const { owner, repo: repoName } = splitRepoFullName(repo.fullName);
    try {
      const { data } = await octokit.rest.checks.listForRef({
        owner,
        repo: repoName,
        ref: headSha,
        per_page: 50,
      });
      const checks = data.check_runs.map((run) => ({
        name: run.name,
        status: run.status,
        conclusion: run.conclusion,
      }));
      if (checks.length === 0) {
        return { state: 'unknown', checks };
      }
      if (checks.some((c) => c.conclusion === 'failure' || c.conclusion === 'timed_out')) {
        return { state: 'failure', checks };
      }
      if (checks.some((c) => c.status !== 'completed')) {
        return { state: 'pending', checks };
      }
      if (checks.every((c) => c.conclusion === 'success' || c.conclusion === 'neutral' || c.conclusion === 'skipped')) {
        return { state: 'success', checks };
      }
      return { state: 'neutral', checks };
    } catch {
      return { state: 'unknown', checks: [] };
    }
  }

  async getRecentPrComments(
    repo: RepoConfig,
    prNumber: number,
  ): Promise<{ author: string; body: string }[]> {
    const octokit = this.createClient(repo);
    const { owner, repo: repoName } = splitRepoFullName(repo.fullName);
    try {
      const { data } = await octokit.rest.issues.listComments({
        owner,
        repo: repoName,
        issue_number: prNumber,
        per_page: 20,
      });
      return data.map((c) => ({
        author: c.user?.login ?? 'unknown',
        body: c.body ?? '',
      }));
    } catch {
      return [];
    }
  }

  async publishReview(
    repo: RepoConfig,
    prNumber: number,
    headSha: string,
    payload: PublishReviewPayload,
  ): Promise<{ reviewId: string; threadMap: Record<string, string> }> {
    const octokit = this.createClient(repo);
    const { owner, repo: repoName } = splitRepoFullName(repo.fullName);

    const { data } = await octokit.rest.pulls.createReview({
      owner,
      repo: repoName,
      pull_number: prNumber,
      commit_id: headSha,
      event: payload.event,
      body: payload.body,
      comments: payload.comments.map((c) => ({
        path: c.path,
        line: c.line,
        side: c.side,
        body: c.body,
      })),
    });

    const threadMap: Record<string, string> = {};
    try {
      const reviewComments = await octokit.rest.pulls.listCommentsForReview({
        owner,
        repo: repoName,
        pull_number: prNumber,
        review_id: data.id,
      });
      for (let i = 0; i < Math.min(reviewComments.data.length, payload.comments.length); i++) {
        threadMap[payload.comments[i].fingerprint] = String(reviewComments.data[i].id);
      }
    } catch {
      // Non-fatal if listing comments fails
    }

    return { reviewId: String(data.id), threadMap };
  }

  async replyToThread(
    repo: RepoConfig,
    prNumber: number,
    threadId: string | null,
    body: string,
  ): Promise<void> {
    const octokit = this.createClient(repo);
    const { owner, repo: repoName } = splitRepoFullName(repo.fullName);
    if (threadId && /^\d+$/.test(threadId)) {
      try {
        await octokit.rest.pulls.createReplyForReviewComment({
          owner,
          repo: repoName,
          pull_number: prNumber,
          comment_id: Number(threadId),
          body,
        });
        return;
      } catch {
        // Fallback to issue comment if comment_id is an issue comment instead of review comment
      }
    }
    await octokit.rest.issues.createComment({
      owner,
      repo: repoName,
      issue_number: prNumber,
      body,
    });
  }
}
