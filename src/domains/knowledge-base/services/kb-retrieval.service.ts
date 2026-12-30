import { sql } from "drizzle-orm";
import { getEnv } from "../../../config/env.js";
import { db } from "../../../db/index.js";
import { logger } from "../../../lib/logger.js";
import type { KbScope, RetrievedKbChunk } from "../types/kb.types.js";
import { generateEmbeddings } from "./kb-embedder.js";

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
					scope: r.scope as KbScope,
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
		scope: r.scope as KbScope,
		headingOrPage: String(r.heading_or_page),
		content: String(r.content),
		score: Number(r.score),
	}));
}
