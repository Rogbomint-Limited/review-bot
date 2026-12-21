import path from 'node:path';
import mammoth from 'mammoth';

export interface ParsedSection {
  headingOrPage: string;
  content: string;
}

export async function parseDocumentBuffer(
  buffer: Buffer,
  filename: string,
  mimeType?: string,
): Promise<{ fullText: string; sections: ParsedSection[] }> {
  const ext = path.extname(filename).toLowerCase();

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    const pdfModule = (await import('pdf-parse/lib/pdf-parse.js' as string)) as {
      default?: (dataBuffer: Buffer) => Promise<{ text: string; numpages: number }>;
    } & ((dataBuffer: Buffer) => Promise<{ text: string; numpages: number }>);
    const pdfParse = pdfModule.default ?? pdfModule;
    const data = await pdfParse(buffer);
    const pages = data.text
      .split(/\f/)
      .map((p) => p.trim())
      .filter(Boolean);
    const sections =
      pages.length > 0
        ? pages.map((content, idx) => ({ headingOrPage: `Page ${idx + 1}`, content }))
        : [{ headingOrPage: 'Document', content: data.text.trim() }];
    return { fullText: data.text.trim(), sections };
  }

  if (
    ext === '.docx' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const result = await mammoth.extractRawText({ buffer });
    const fullText = result.value.trim();
    return { fullText, sections: splitByMarkdownHeadings(fullText) };
  }

  // Default: Markdown / plain text
  const text = buffer.toString('utf8').trim();
  return { fullText: text, sections: splitByMarkdownHeadings(text) };
}

export function splitByMarkdownHeadings(text: string): ParsedSection[] {
  const lines = text.split(/\r?\n/);
  const sections: ParsedSection[] = [];
  let currentHeading = 'Overview';
  let buffer: string[] = [];

  const flush = () => {
    const content = buffer.join('\n').trim();
    if (content) {
      sections.push({ headingOrPage: currentHeading, content });
    }
    buffer = [];
  };

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flush();
      currentHeading = headingMatch[2].trim();
    } else {
      buffer.push(line);
    }
  }
  flush();

  return sections.length > 0 ? sections : [{ headingOrPage: 'Document', content: text }];
}
