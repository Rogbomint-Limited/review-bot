import { eq, sql } from "drizzle-orm";
import { getEnv } from "../config/env.js";
import { logger } from "../config/logger.js";
import { db } from "../db/index.js";
import { auditLogs, kbChunks, kbDocuments } from "../db/schema.js";
import { chunkSections } from "./chunker.js";
import { generateEmbeddings } from "./embedder.js";
import { splitByMarkdownHeadings } from "./parser.js";

export interface RetrievedKbChunk {
	chunkId: string;
	docId: string;
	title: string;
	category: string;
	scope: "org" | "repo" | "service";
	headingOrPage: string;
	content: string;
	score: number;
}

export async function ingestKbDocument(docId: string): Promise<{ chunkCount: number }> {
	const [doc] = await db.select().from(kbDocuments).where(eq(kbDocuments.id, docId)).limit(1);
	if (!doc) {
		throw new Error(`KB document ${docId} not found`);
	}

	const sections = splitByMarkdownHeadings(doc.rawContent);
	const chunks = chunkSections(sections);

	let embeddings: (number[] | null)[] = chunks.map(() => null);
	if (getEnv().EMBEDDING_API_KEY && chunks.length > 0) {
		try {
			const batchSize = 32;
			const all: number[][] = [];
			for (let i = 0; i < chunks.length; i += batchSize) {
				const slice = chunks
					.slice(i, i + batchSize)
					.map((c) => `${doc.title} — ${c.headingOrPage}\n${c.content}`);
				const vecs = await generateEmbeddings(slice);
				all.push(...vecs);
			}
			embeddings = all;
		} catch (err) {
			logger.warn({ docId, err }, "Embedding generation failed; storing chunks without vectors");
		}
	}

	await db.transaction(async (tx) => {
		await tx.delete(kbChunks).where(eq(kbChunks.docId, docId));
		if (chunks.length > 0) {
			await tx.insert(kbChunks).values(
				chunks.map((c, idx) => ({
					docId,
					chunkIndex: c.chunkIndex,
					headingOrPage: c.headingOrPage,
					content: c.content,
					embedding: embeddings[idx] ?? null,
				})),
			);
		}
		await tx.update(kbDocuments).set({ updatedAt: new Date() }).where(eq(kbDocuments.id, docId));
	});

	await db.insert(auditLogs).values({
		actor: "bot",
		action: "kb.ingested",
		repoId: doc.repoId,
		details: {
			docId,
			title: doc.title,
			chunkCount: chunks.length,
			embedded: embeddings.some(Boolean),
		},
	});

	return { chunkCount: chunks.length };
}

export function normalizeRepoIds(
	legacyRepoId?: string | null,
	repoIds?: string[] | null,
): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const id of [...(repoIds ?? []), legacyRepoId ?? ""]) {
		const trimmed = id.trim();
		if (!trimmed || seen.has(trimmed)) continue;
		seen.add(trimmed);
		result.push(trimmed);
	}
	return result;
}

export async function retrieveActiveKbChunks(params: {
	queryText: string;
	repoId: string;
	limit?: number;
}): Promise<RetrievedKbChunk[]> {
	const limit = params.limit ?? 8;
	const env = getEnv();

	// Skip embedding API calls when no active KB chunks exist for this org/repo
	const existsRes = await db.execute(sql`
    SELECT 1
    FROM kb_chunks c
    INNER JOIN kb_documents d ON d.id = c.doc_id
    WHERE d.status = 'active'
      AND (
        d.scope = 'org'
        OR d.repo_id = ${params.repoId}::uuid
        OR EXISTS (
          SELECT 1 FROM kb_document_repos kdr
          WHERE kdr.doc_id = d.id AND kdr.repo_id = ${params.repoId}::uuid
        )
      )
    LIMIT 1
  `);
	if (existsRes.rows.length === 0) {
		return [];
	}

	if (env.EMBEDDING_API_KEY && params.queryText.trim()) {
		try {
			const [queryVec] = await generateEmbeddings([params.queryText.slice(0, 4000)]);
			if (queryVec) {
				const vecLiteral = `[${queryVec.join(",")}]`;
				const rows = await db.execute(sql`
          SELECT
            c.id AS chunk_id,
            d.id AS doc_id,
            d.title,
            d.category,
            d.scope,
            c.heading_or_page,
            c.content,
            (1 - (c.embedding <=> ${vecLiteral}::vector))
              + CASE
                  WHEN d.scope IN ('service', 'repo') AND (
                    d.repo_id = ${params.repoId}::uuid
                    OR EXISTS (
                      SELECT 1 FROM kb_document_repos kdr
                      WHERE kdr.doc_id = d.id AND kdr.repo_id = ${params.repoId}::uuid
                    )
                  ) THEN 0.15
                  WHEN d.scope = 'org' THEN 0.0
                  ELSE -1.0
                END AS score
          FROM kb_chunks c
          INNER JOIN kb_documents d ON d.id = c.doc_id
          WHERE d.status = 'active'
            AND c.embedding IS NOT NULL
            AND (
              d.scope = 'org'
              OR d.repo_id = ${params.repoId}::uuid
              OR EXISTS (
                SELECT 1 FROM kb_document_repos kdr
                WHERE kdr.doc_id = d.id AND kdr.repo_id = ${params.repoId}::uuid
              )
            )
          ORDER BY score DESC
          LIMIT ${limit}
        `);

				return (rows.rows as Record<string, any>[]).map((r) => ({
					chunkId: String(r.chunk_id),
					docId: String(r.doc_id),
					title: String(r.title),
					category: String(r.category),
					scope: r.scope as "org" | "repo" | "service",
					headingOrPage: String(r.heading_or_page),
					content: String(r.content),
					score: Number(r.score),
				}));
			}
		} catch (err) {
			logger.warn({ err }, "pgvector retrieval failed; falling back to keyword match");
		}
	}

	// Fallback when embeddings aren't configured: return recent active org/repo KB chunks
	const fallback = await db.execute(sql`
    SELECT
      c.id AS chunk_id,
      d.id AS doc_id,
      d.title,
      d.category,
      d.scope,
      c.heading_or_page,
      c.content,
      CASE
        WHEN d.repo_id = ${params.repoId}::uuid
          OR EXISTS (
            SELECT 1 FROM kb_document_repos kdr
            WHERE kdr.doc_id = d.id AND kdr.repo_id = ${params.repoId}::uuid
          ) THEN 1.0
        ELSE 0.5
      END AS score
    FROM kb_chunks c
    INNER JOIN kb_documents d ON d.id = c.doc_id
    WHERE d.status = 'active'
      AND (
        d.scope = 'org'
        OR d.repo_id = ${params.repoId}::uuid
        OR EXISTS (
          SELECT 1 FROM kb_document_repos kdr
          WHERE kdr.doc_id = d.id AND kdr.repo_id = ${params.repoId}::uuid
        )
      )
    ORDER BY score DESC, d.updated_at DESC, c.chunk_index ASC
    LIMIT ${limit}
  `);

	return (fallback.rows as Record<string, any>[]).map((r) => ({
		chunkId: String(r.chunk_id),
		docId: String(r.doc_id),
		title: String(r.title),
		category: String(r.category),
		scope: r.scope as "org" | "repo" | "service",
		headingOrPage: String(r.heading_or_page),
		content: String(r.content),
		score: Number(r.score),
	}));
}
