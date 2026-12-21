import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createSessionToken,
  isEmailAllowed,
  isGithubUserAllowed,
  verifySessionToken,
} from '../src/admin/auth.js';
import { decryptSecret, encryptSecret, hashContent } from '../src/config/crypto.js';
import { extractGithubIssueRefs, parseIssueSections } from '../src/issues/github.js';
import {
  escapeHtml,
  formatGoogleChatPayload,
  formatSlackPayload,
  formatTelegramMessage,
} from '../src/notify/formatters.js';
import { verifyGithubSignature } from '../src/providers/github.js';
import { bundleChangedFiles } from '../src/review/bundler.js';
import { filterDiffs, matchesAnyGlob } from '../src/review/rule_gate.js';
import {
  buildValidLineMap,
  deduplicateFindings,
  parseValidHunkLines,
  reconcileVerdict,
  validateFindingCoordinates,
} from '../src/review/verifier.js';

describe('crypto helpers', () => {
  it('round-trips AES-256-GCM encryption', () => {
    const key = crypto.randomBytes(32).toString('base64');
    const secret = JSON.stringify({ webhook_url: 'https://hooks.slack.com/services/T/B/X' });
    const enc = encryptSecret(secret, key);
    expect(enc).toMatch(/^v1:/);
    expect(enc).not.toContain('hooks.slack.com');
    expect(decryptSecret(enc, key)).toBe(secret);
  });

  it('produces deterministic sha256 content hashes', () => {
    expect(hashContent('hello')).toBe(hashContent('hello'));
    expect(hashContent('hello')).not.toBe(hashContent('world'));
  });
});

describe('admin OIDC / GitHub OAuth helpers', () => {
  it('signs and verifies session tokens', () => {
    const key = crypto.randomBytes(32).toString('base64');
    const user = {
      id: '42',
      email: 'alice@example.com',
      name: 'Alice',
      provider: 'github' as const,
    };
    const token = createSessionToken(user, key);
    expect(verifySessionToken(token, key)).toEqual(user);
    expect(verifySessionToken(token, crypto.randomBytes(32).toString('base64'))).toBeNull();
  });

  it('enforces email and GitHub allowlists', () => {
    expect(isEmailAllowed('alice@company.com', ['alice@company.com'], true)).toBe(true);
    expect(isEmailAllowed('bob@company.com', ['alice@company.com'], true)).toBe(false);
    expect(isEmailAllowed('bob@company.com', [], true)).toBe(false);
    expect(isEmailAllowed('bob@company.com', [], false)).toBe(true);

    expect(
      isGithubUserAllowed({
        login: 'octocat',
        email: 'octo@github.com',
        orgs: ['my-org'],
        allowedLogins: [],
        allowedOrgs: ['my-org'],
        allowedEmails: [],
        isProduction: true,
      }),
    ).toBe(true);

    expect(
      isGithubUserAllowed({
        login: 'stranger',
        email: 'stranger@other.com',
        orgs: ['other-org'],
        allowedLogins: ['octocat'],
        allowedOrgs: ['my-org'],
        allowedEmails: [],
        isProduction: true,
      }),
    ).toBe(false);
  });
});

describe('GitHub webhook signature & issue parsing', () => {
  it('verifies HMAC-SHA256 signatures', () => {
    const secret = 'top-secret';
    const body = Buffer.from(JSON.stringify({ action: 'opened' }));
    const sig = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
    expect(verifyGithubSignature(secret, body, sig)).toBe(true);
    expect(verifyGithubSignature(secret, body, 'sha256=bad')).toBe(false);
    expect(verifyGithubSignature('', body, sig)).toBe(false);
  });

  it('extracts local, cross-repo, and branch issue references', () => {
    const refs = extractGithubIssueRefs(
      'Closes #412 and relates to acme/billing#99 on branch feat/412-usage-check',
      'acme/api',
    );
    expect(refs).toEqual([
      { repoFullName: 'acme/billing', issueNumber: 99 },
      { repoFullName: 'acme/api', issueNumber: 412 },
    ]);
  });

  it('parses acceptance criteria and scope exclusions', () => {
    const parsed = parseIssueSections(`
## Acceptance Criteria
- [x] Enforce creator usage balance before publish
- [ ] Log audit event

## Out of Scope
- Mobile push notifications
`);
    expect(parsed.acceptance_criteria).toEqual([
      'Enforce creator usage balance before publish',
      'Log audit event',
    ]);
    expect(parsed.scope_exclusions).toEqual(['Mobile push notifications']);
  });
});

describe('rule_gate and bundler', () => {
  it('matches watched branches and filters ignored paths / lockfiles', () => {
    expect(matchesAnyGlob('dev', ['dev', 'release/*'])).toBe(true);
    expect(matchesAnyGlob('release/v1.2', ['dev', 'release/*'])).toBe(true);
    expect(matchesAnyGlob('main', ['dev'])).toBe(false);

    const filtered = filterDiffs(
      [
        { path: 'src/payments/charge.ts', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b', additions: 1, deletions: 1 },
        { path: 'pnpm-lock.yaml', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b', additions: 1, deletions: 1 },
        { path: 'dist/bundle.js', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b', additions: 1, deletions: 1 },
        { path: 'assets/logo.png', status: 'added', patch: '', additions: 0, deletions: 0 },
      ],
      ['**/dist/**'],
    );
    expect(filtered.map((f) => f.path)).toEqual(['src/payments/charge.ts']);
  });

  it('prioritizes high-risk bundles first', () => {
    const bundles = bundleChangedFiles([
      { path: 'src/ui/button.ts', status: 'modified', patch: '@@ -1 +1 @@\n+x', additions: 1, deletions: 0 },
      { path: 'src/payments/charge.ts', status: 'modified', patch: '@@ -1 +1 @@\n+y', additions: 1, deletions: 0 },
      { path: 'src/payments/charge.test.ts', status: 'modified', patch: '@@ -1 +1 @@\n+z', additions: 1, deletions: 0 },
    ]);
    expect(bundles[0].isHighRisk).toBe(true);
    expect(bundles[0].files.map((f) => f.path)).toContain('src/payments/charge.ts');
  });
});

describe('verifier hunk validation & verdict reconciliation', () => {
  const samplePatch = [
    '@@ -10,4 +10,5 @@',
    ' const a = 1;',
    '-const b = 2;',
    '+const b = 3;',
    '+const c = 4;',
    ' return a + b;',
  ].join('\n');

  it('parses valid LEFT and RIGHT hunk line numbers', () => {
    const valid = parseValidHunkLines(samplePatch);
    expect(valid.right.has(11)).toBe(true);
    expect(valid.right.has(12)).toBe(true);
    expect(valid.left.has(11)).toBe(true);
    expect(valid.right.has(500)).toBe(false);
  });

  it('snaps nearby lines and demotes far out-of-hunk lines', () => {
    const lineMap = buildValidLineMap([
      { path: 'src/app.ts', status: 'modified', patch: samplePatch, additions: 2, deletions: 1 },
    ]);
    const validated = validateFindingCoordinates(
      [
        {
          fingerprint: 'f1',
          source: 'issue_ac',
          severity: 'blocker',
          file_path: 'src/app.ts',
          line: 14, // within 3 lines of 13
          side: 'RIGHT',
          title: 'Near hunk',
          description: '',
          evidence: '',
        },
        {
          fingerprint: 'f2',
          source: 'code_quality',
          severity: 'warning',
          file_path: 'src/app.ts',
          line: 999,
          side: 'RIGHT',
          title: 'Far from hunk',
          description: '',
          evidence: '',
        },
      ],
      lineMap,
    );
    expect(validated[0].inlineValid).toBe(true);
    expect(validated[1].inlineValid).toBe(false);
  });

  it('deduplicates resolved/withdrawn/overridden findings and reconciles verdicts', () => {
    const deduped = deduplicateFindings(
      [
        {
          fingerprint: 'old-resolved',
          source: 'kb_policy',
          severity: 'blocker',
          file_path: 'src/a.ts',
          line: 1,
          side: 'RIGHT',
          title: 'Old',
          description: '',
          evidence: '',
          inlineValid: true,
        },
        {
          fingerprint: 'new-warning',
          source: 'code_quality',
          severity: 'warning',
          file_path: 'src/b.ts',
          line: 2,
          side: 'RIGHT',
          title: 'New',
          description: '',
          evidence: '',
          inlineValid: true,
        },
      ],
      [{ fingerprint: 'old-resolved', status: 'resolved' }],
    );
    expect(deduped.map((d) => d.fingerprint)).toEqual(['new-warning']);
    expect(
      reconcileVerdict({ findings: deduped, ciStatus: { state: 'success', checks: [] } }),
    ).toBe('approved');
    expect(
      reconcileVerdict({
        findings: [{ ...deduped[0], severity: 'blocker' }],
        ciStatus: { state: 'success', checks: [] },
      }),
    ).toBe('changes_requested');
  });
});

describe('notification formatters', () => {
  const sampleEvent = {
    event: 'blocker.detected' as const,
    repo: 'org/service-a',
    pr_number: 128,
    pr_url: 'https://github.com/org/service-a/pull/128',
    branch: 'dev',
    decision: 'changes_requested',
    linked_issue: '#412',
    blocker_count: 2,
    summary: 'Missing <balance> check & enforcement.',
    timestamp: '2026-12-19T16:30:00Z',
  };

  it('formats Slack Block Kit, escaped Telegram HTML, and Google Chat Cards v2', () => {
    const slack = formatSlackPayload(sampleEvent);
    expect(Array.isArray(slack.blocks)).toBe(true);

    const tg = formatTelegramMessage(sampleEvent);
    expect(tg).toContain('&lt;balance&gt;');
    expect(tg).toContain('&amp;');
    expect(escapeHtml('<script>')).toBe('&lt;script&gt;');

    const gchat = formatGoogleChatPayload(sampleEvent);
    expect(Array.isArray(gchat.cardsV2)).toBe(true);
  });
});
