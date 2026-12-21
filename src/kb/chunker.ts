import type { ParsedSection } from './parser.js';

export interface TextChunk {
  chunkIndex: number;
  headingOrPage: string;
  content: string;
}

export function chunkSections(
  sections: ParsedSection[],
  opts?: { maxChars?: number; overlapChars?: number },
): TextChunk[] {
  const maxChars = opts?.maxChars ?? 1600;
  const overlapChars = opts?.overlapChars ?? 200;
  const chunks: TextChunk[] = [];
  let chunkIndex = 0;

  for (const section of sections) {
    const text = section.content.trim();
    if (!text) continue;

    if (text.length <= maxChars) {
      chunks.push({
        chunkIndex: chunkIndex++,
        headingOrPage: section.headingOrPage,
        content: text,
      });
      continue;
    }

    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + maxChars, text.length);
      if (end < text.length) {
        const lastBreak = Math.max(text.lastIndexOf('\n\n', end), text.lastIndexOf('. ', end));
        if (lastBreak > start + Math.floor(maxChars * 0.5)) {
          end = lastBreak + 1;
        }
      }
      const slice = text.slice(start, end).trim();
      if (slice) {
        chunks.push({
          chunkIndex: chunkIndex++,
          headingOrPage: section.headingOrPage,
          content: slice,
        });
      }
      if (end >= text.length) break;
      start = Math.max(end - overlapChars, start + 1);
    }
  }

  return chunks;
}
