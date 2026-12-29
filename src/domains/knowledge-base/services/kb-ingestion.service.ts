import { eq } from "drizzle-orm";
import { getEnv } from "../../../config/env.js";
import { db } from "../../../db/index.js";
import { logger } from "../../../lib/logger.js";
import { recordAuditEvent } from "../../audit/index.js";
import { kbChunks, kbDocuments } from "../schema.js";
import { chunkSections } from "./kb-chunker.js";
import { generateEmbeddings } from "./kb-embedder.js";
import { splitByMarkdownHeadings } from "./kb-parser.js";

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

	await recordAuditEvent({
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
