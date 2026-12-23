import { createAppAuth } from "@octokit/auth-app";
import { Octokit } from "@octokit/rest";
import { decryptSecret } from "../config/crypto.js";
import { getEnv } from "../config/env.js";
import { logger } from "../config/logger.js";
import type { RepoConfig } from "../providers/types.js";
import type { IssueProvider, IssueRef, LinkedIssue } from "./types.js";

export function extractGithubIssueRefs(text: string, defaultRepoFullName: string): IssueRef[] {
	const seen = new Set<string>();
	const refs: IssueRef[] = [];

	const addRef = (repoFullName: string, issueNumber: number) => {
		if (!Number.isInteger(issueNumber) || issueNumber <= 0) return;
		const key = `${repoFullName.toLowerCase()}#${issueNumber}`;
		if (seen.has(key)) return;
		seen.add(key);
		refs.push({ repoFullName, issueNumber });
	};

	// Match full GitHub issue URLs: https://github.com/org/repo/issues/123
	const issueUrlRe =
		/https?:\/\/github\.com\/([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)\/issues\/(\d+)\b/gi;
	for (const match of text.matchAll(issueUrlRe)) {
		addRef(match[1], Number(match[2]));
	}

	// Match cross-repo references: org/repo#123
	const crossRepoRe = /\b([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)#(\d+)\b/g;
	for (const match of text.matchAll(crossRepoRe)) {
		addRef(match[1], Number(match[2]));
	}

	// Match local references: #123, `#123`, **#123**, Fixes #123, Fixes#123
	const localHashRe =
		/(?:^|[\s([:,;`*_'"]|\b(?:fix(?:es|ed)?|close[sd]?|resolve[sd]?|refs?|issue))#(\d+)\b/gi;
	for (const match of text.matchAll(localHashRe)) {
		addRef(defaultRepoFullName, Number(match[1]));
	}

	const branchIssueRe = /\b(?:issue|fix|feat|chore|bug)[/-](\d+)\b/gi;
	for (const match of text.matchAll(branchIssueRe)) {
		addRef(defaultRepoFullName, Number(match[1]));
	}

	return refs;
}

export function parseIssueSections(body: string): {
	acceptance_criteria: string[];
	scope_exclusions: string[];
} {
	const lines = body.split(/\r?\n/);
	const acceptance: string[] = [];
	const exclusions: string[] = [];
	let section: "none" | "ac" | "exclude" = "none";

	for (const rawLine of lines) {
		const line = rawLine.trim();
		if (/^#{1,4}\s+/.test(line)) {
			const heading = line.toLowerCase();
			if (/acceptance criteria|requirements|checklist|expected behavior/.test(heading)) {
				section = "ac";
				continue;
			}
			if (/out of scope|non-goals|scope exclusions|exclusions/.test(heading)) {
				section = "exclude";
				continue;
			}
			section = "none";
			continue;
		}

		const bullet = line.match(/^(?:[-*]|\d+\.)\s+(?:\[[ xX]\]\s+)?(.+)$/);
		if (!bullet) continue;

		if (section === "ac") {
			acceptance.push(bullet[1].trim());
		} else if (section === "exclude") {
			exclusions.push(bullet[1].trim());
		}
	}

	return { acceptance_criteria: acceptance, scope_exclusions: exclusions };
}

export class GitHubIssuesAdapter implements IssueProvider {
	extractIssueRefs(text: string, repoFullName: string): IssueRef[] {
		return extractGithubIssueRefs(text, repoFullName);
	}

	private createClient(repo: RepoConfig): Octokit {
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

		const env = getEnv();
		if (env.GITHUB_APP_ID && env.GITHUB_PRIVATE_KEY_BASE64 && repo.installationId) {
			return new Octokit({
				authStrategy: createAppAuth,
				auth: {
					appId: env.GITHUB_APP_ID,
					privateKey: Buffer.from(env.GITHUB_PRIVATE_KEY_BASE64, "base64").toString("utf8"),
					installationId: Number(repo.installationId),
				},
			});
		}

		throw new Error(`No GitHub credentials configured for ${repo.fullName}`);
	}

	async getIssue(
		repo: RepoConfig,
		repoFullName: string,
		issueNumber: number,
	): Promise<LinkedIssue | null> {
		const [owner, repoName] = repoFullName.split("/");
		if (!owner || !repoName) return null;

		const octokit = this.createClient(repo);
		try {
			const { data } = await octokit.rest.issues.get({
				owner,
				repo: repoName,
				issue_number: issueNumber,
			});
			const body = data.body ?? "";
			const parsed = parseIssueSections(body);
			return {
				id: `${repoFullName}#${issueNumber}`,
				repoFullName,
				number: issueNumber,
				title: data.title,
				url: data.html_url,
				body,
				acceptance_criteria: parsed.acceptance_criteria,
				scope_exclusions: parsed.scope_exclusions,
			};
		} catch (err) {
			logger.warn({ repoFullName, issueNumber, err }, "Failed to fetch linked GitHub issue");
			return null;
		}
	}
}
