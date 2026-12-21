import path from 'node:path';
import type { FileDiff } from '../providers/types.js';

export interface ReviewBundle {
  id: string;
  label: string;
  files: FileDiff[];
  estimatedTokens: number;
  isHighRisk: boolean;
}

const HIGH_RISK_RE = /(?:^|\/)(auth|payment|payments|billing|entitlement|migration|migrations|policy|gateway|security|crypto|webhook)/i;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function isHighRiskPath(filePath: string): boolean {
  return HIGH_RISK_RE.test(filePath);
}

function normalizePairStem(filePath: string): string {
  const base = path.basename(filePath);
  const stem = base
    .replace(/\.(test|spec)\.(ts|tsx|js|jsx|py|go)$/i, '')
    .replace(/\.(ts|tsx|js|jsx|py|go)$/i, '');
  const dir = path.dirname(filePath).replace(/\/(__tests__|tests|test)$/i, '');
  return `${dir}/${stem}`.toLowerCase();
}

function directoryBucket(filePath: string): string {
  const parts = filePath.split('/');
  if (parts.length <= 2) return parts[0] ?? 'root';
  return parts.slice(0, 2).join('/');
}

export function bundleChangedFiles(
  files: FileDiff[],
  opts?: { maxTokensPerBundle?: number },
): ReviewBundle[] {
  const maxTokens = opts?.maxTokensPerBundle ?? 6000;

  // Group files by test+source stem first, then by top-level 2-segment directory prefix
  const stemToGroup = new Map<string, string>();
  const groups = new Map<string, FileDiff[]>();

  for (const file of files) {
    const stem = normalizePairStem(file.path);
    const dir = directoryBucket(file.path);
    const groupKey = stemToGroup.get(stem) ?? dir;
    stemToGroup.set(stem, groupKey);

    const existing = groups.get(groupKey) ?? [];
    existing.push(file);
    groups.set(groupKey, existing);
  }

  const bundles: ReviewBundle[] = [];
  let bundleSeq = 1;

  for (const [label, groupFiles] of groups.entries()) {
    let currentFiles: FileDiff[] = [];
    let currentTokens = 0;

    const flush = () => {
      if (currentFiles.length === 0) return;
      bundles.push({
        id: `bundle-${bundleSeq++}`,
        label,
        files: currentFiles,
        estimatedTokens: currentTokens,
        isHighRisk: currentFiles.some((f) => isHighRiskPath(f.path)),
      });
      currentFiles = [];
      currentTokens = 0;
    };

    for (const file of groupFiles) {
      const fileTokens = estimateTokens(file.patch) + 40;
      if (currentFiles.length > 0 && currentTokens + fileTokens > maxTokens) {
        flush();
      }
      currentFiles.push(file);
      currentTokens += fileTokens;
    }
    flush();
  }

  // Prioritize high-risk bundles first
  return bundles.sort((a, b) => {
    if (a.isHighRisk !== b.isHighRisk) return a.isHighRisk ? -1 : 1;
    return b.estimatedTokens - a.estimatedTokens;
  });
}
