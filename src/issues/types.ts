import type { RepoConfig } from '../providers/types.js';

export interface IssueRef {
  repoFullName: string;
  issueNumber: number;
}

export interface LinkedIssue {
  id: string;
  repoFullName: string;
  number: number;
  title: string;
  url: string;
  body: string;
  acceptance_criteria: string[];
  scope_exclusions: string[];
}

export interface IssueProvider {
  extractIssueRefs(text: string, repoFullName: string): IssueRef[];
  getIssue(repo: RepoConfig, repoFullName: string, issueNumber: number): Promise<LinkedIssue | null>;
}
