import fs from 'node:fs';
import path from 'node:path';
import { TieredLlmAdapter } from '../src/llm/port.js';
import type { ChangeRequest, FileDiff, RepoConfig } from '../src/providers/types.js';
import { bundleChangedFiles } from '../src/review/bundler.js';
import { runReviewerOnBundle } from '../src/review/reviewer.js';
import { buildValidLineMap, validateFindingCoordinates } from '../src/review/verifier.js';

interface EvalFixture {
  id: string;
  pr: ChangeRequest;
  files: FileDiff[];
  expectedBlockerFingerprints?: string[];
  linkedIssues?: {
    id: string;
    repoFullName: string;
    number: number;
    title: string;
    url: string;
    body: string;
    acceptance_criteria: string[];
    scope_exclusions: string[];
  }[];
  kbChunks?: {
    chunkId: string;
    docId: string;
    title: string;
    category: string;
    scope: 'org' | 'repo' | 'service';
    headingOrPage: string;
    content: string;
    score: number;
  }[];
}

async function main() {
  const fixturePath = process.argv[2];
  if (!fixturePath) {
    console.log('Usage: pnpm eval:pr <path-to-fixtures.json>');
    console.log('Fixture format: Array<{ id, pr, files, linkedIssues?, kbChunks?, expectedBlockerFingerprints? }>');
    process.exit(0);
  }

  const resolved = path.resolve(process.cwd(), fixturePath);
  const fixtures = JSON.parse(fs.readFileSync(resolved, 'utf8')) as EvalFixture[];
  const llm = new TieredLlmAdapter();

  let totalBlockers = 0;
  let matchedBlockers = 0;
  let expectedTotal = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;

  for (const fx of fixtures) {
    const repo: RepoConfig = {
      id: '00000000-0000-0000-0000-000000000000',
      provider: fx.pr.provider,
      fullName: fx.pr.repoFullName,
      installationId: null,
      credentialsEnc: null,
      watchedBranches: [fx.pr.targetBranch],
      ignoredPaths: [],
      policyInstructions: '',
      requireLinkedIssue: false,
      defaultModelProfile: 'fast',
    };

    const bundles = bundleChangedFiles(fx.files);
    const validMap = buildValidLineMap(fx.files);
    const findings = [];

    for (const bundle of bundles) {
      const res = await runReviewerOnBundle({
        repo,
        pr: fx.pr,
        bundle,
        isDelta: false,
        llm,
        context: {
          linkedIssues: fx.linkedIssues ?? [],
          kbChunks: fx.kbChunks ?? [],
          policyInstructions: '',
          priorFindings: [],
          crossRepoHints: [],
          ciStatus: { state: 'success', checks: [] },
        },
      });
      totalInputTokens += res.inputTokens;
      totalOutputTokens += res.outputTokens;
      findings.push(...res.output.findings);
    }

    const validated = validateFindingCoordinates(findings, validMap);
    const blockers = validated.filter((f) => f.severity === 'blocker');
    totalBlockers += blockers.length;

    const expected = new Set(fx.expectedBlockerFingerprints ?? []);
    expectedTotal += expected.size;
    for (const b of blockers) {
      if (expected.has(b.fingerprint)) matchedBlockers++;
    }

    console.log(
      `[${fx.id}] bundles=${bundles.length} findings=${validated.length} blockers=${blockers.length} inlineValid=${validated.filter((v) => v.inlineValid).length}`,
    );
  }

  console.log('---');
  console.log(`Fixtures: ${fixtures.length}`);
  console.log(`Total blockers flagged: ${totalBlockers}`);
  if (expectedTotal > 0) {
    console.log(`Blocker recall: ${((matchedBlockers / expectedTotal) * 100).toFixed(1)}%`);
  }
  console.log(`Tokens: input=${totalInputTokens} output=${totalOutputTokens}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
