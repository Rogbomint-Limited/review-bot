import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { repoDependencies, repos, type ReviewFindingRow } from '../db/schema.js';
import type { LinkedIssue } from '../issues/types.js';
import { retrieveActiveKbChunks, type RetrievedKbChunk } from '../kb/retriever.js';
import type { CiStatus, GitProvider, RepoConfig } from '../providers/types.js';
import type { ReviewBundle } from './bundler.js';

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

export async function assembleGroundContext(params: {
  repo: RepoConfig;
  bundle: ReviewBundle;
  linkedIssues: LinkedIssue[];
  priorFindings: ReviewFindingRow[];
  ciStatus: CiStatus;
  gitProvider: GitProvider;
}): Promise<GroundedContext> {
  const { repo, bundle, linkedIssues, priorFindings, ciStatus, gitProvider } = params;

  const queryParts = [
    ...linkedIssues.map((i) => `${i.title}\n${i.acceptance_criteria.join('\n')}`),
    ...bundle.files.map((f) => `${f.path}\n${f.patch.slice(0, 500)}`),
  ];
  const kbChunks = await retrieveActiveKbChunks({
    queryText: queryParts.join('\n\n'),
    repoId: repo.id,
    limit: 8,
  });

  // Load cross-repo dependencies
  const deps = await db
    .select({
      relationship: repoDependencies.relationship,
      contractHint: repoDependencies.contractHint,
      targetFullName: repos.fullName,
      targetProvider: repos.provider,
      targetInstallationId: repos.installationId,
      targetCredentialsEnc: repos.credentialsEnc,
      targetWatchedBranches: repos.watchedBranches,
      targetIgnoredPaths: repos.ignoredPaths,
      targetPolicy: repos.policyInstructions,
      targetRequireIssue: repos.requireLinkedIssue,
      targetModelProfile: repos.defaultModelProfile,
      targetId: repos.id,
    })
    .from(repoDependencies)
    .innerJoin(repos, eq(repos.id, repoDependencies.targetRepoId))
    .where(eq(repoDependencies.sourceRepoId, repo.id));

  const diffCorpus = bundle.files.map((f) => `${f.path}\n${f.patch}`).join('\n');
  const crossRepoHints: CrossRepoHint[] = [];

  for (const dep of deps) {
    const mentioned =
      diffCorpus.includes(dep.targetFullName) ||
      (dep.contractHint &&
        dep.contractHint
          .split(/[\s,;]+/)
          .filter((t) => t.length >= 4)
          .some((t) => diffCorpus.includes(t)));

    if (!mentioned) continue;

    let snippet: string | null = null;
    if (dep.contractHint && /^[\w./-]+\.(yaml|yml|json|proto|ts|md)$/i.test(dep.contractHint.trim())) {
      try {
        const targetCfg: RepoConfig = {
          id: dep.targetId,
          provider: dep.targetProvider,
          fullName: dep.targetFullName,
          installationId: dep.targetInstallationId,
          credentialsEnc: dep.targetCredentialsEnc,
          watchedBranches: dep.targetWatchedBranches,
          ignoredPaths: dep.targetIgnoredPaths,
          policyInstructions: dep.targetPolicy,
          requireLinkedIssue: dep.targetRequireIssue,
          defaultModelProfile: dep.targetModelProfile,
        };
        const content = await gitProvider.getFileAtRef(targetCfg, dep.contractHint.trim(), 'HEAD');
        if (content) {
          snippet = content.slice(0, 1500);
        }
      } catch {
        snippet = null;
      }
    }

    crossRepoHints.push({
      targetRepoFullName: dep.targetFullName,
      relationship: dep.relationship,
      contractHint: dep.contractHint,
      snippet,
    });
  }

  return {
    linkedIssues,
    kbChunks,
    policyInstructions: repo.policyInstructions,
    priorFindings: priorFindings.map((f) => ({
      id: f.id,
      fingerprint: f.fingerprint,
      status: f.status,
      severity: f.severity,
      filePath: f.filePath,
      line: f.line,
      title: f.title,
    })),
    crossRepoHints,
    ciStatus,
  };
}
