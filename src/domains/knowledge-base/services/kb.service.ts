import { desc, eq, sql } from "drizzle-orm";
import { db } from "../../../db/index.js";
import { hashContent } from "../../../lib/crypto.js";
import { getQueues } from "../../../queue/queues.js";
import { recordAuditEvent } from "../../audit/index.js";
import { toKbDocumentDto, type KbDocumentDto } from "../dtos/kb.dto.js";
import { kbChunks, kbDocumentRepos, kbDocuments } from "../schema.js";
import type { KbCategory, KbScope, KbStatus } from "../types/kb.types.js";
import type { PatchKbInput } from "../validators/kb.validator.js";
import { normalizeRepoIds } from "./kb-retrieval.service.js";

export async function listKbDocuments(): Promise<KbDocumentDto[]> {
	const [docs, chunkCounts, docRepoLinks] = await Promise.all([
		db.select().from(kbDocuments).orderBy(desc(kbDocuments.updatedAt)),
		db
			.select({
				docId: kbChunks.docId,
				count: sql<number>`count(*)::int`,
			})
			.from(kbChunks)
			.groupBy(kbChunks.docId),
		db.select().from(kbDocumentRepos),
	]);

	const countMap = new Map(chunkCounts.map((c) => [c.docId, c.count]));
	const repoLinksMap = new Map<string, string[]>();
	for (const link of docRepoLinks) {
		const list = repoLinksMap.get(link.docId) ?? [];
		list.push(link.repoId);
		repoLinksMap.set(link.docId, list);
	}

	return docs.map((doc) =>
		toKbDocumentDto(doc, normalizeRepoIds(doc.repoId, repoLinksMap.get(doc.id)), {
			includePreview: true,
			chunkCount: countMap.get(doc.id) ?? 0,
		}),
	);
}

export async function createKbDocument(params: {
	title: string;
	scope: KbScope;
	repoId: string | null;
	repoIds: string[];
	category: KbCategory;
	status: KbStatus;
	supersedesDocId: string | null;
	filename: string;
	rawContent: string;
	actor: string;
}): Promise<{ ok: true; document: KbDocumentDto } | { ok: false; status: 400; error: string }> {
	if (!params.title || !params.rawContent) {
		return { ok: false, status: 400, error: "Both title and document content/file are required" };
	}

	const effectiveRepoIds =
		params.scope === "org" ? [] : normalizeRepoIds(params.repoId, params.repoIds);
	const primaryRepoId = effectiveRepoIds[0] ?? null;

	if (params.scope !== "org" && effectiveRepoIds.length === 0) {
		return {
			ok: false,
			status: 400,
			error: "Select at least one repository for repo or service-scoped documents",
		};
	}

	const created = await db.transaction(async (tx) => {
		const [doc] = await tx
			.insert(kbDocuments)
			.values({
				title: params.title,
				scope: params.scope,
				repoId: primaryRepoId,
				category: params.category,
				status: params.status,
				supersedesDocId: params.supersedesDocId,
				sourceFilename: params.filename,
				contentHash: hashContent(params.rawContent),
				rawContent: params.rawContent,
				createdBy: params.actor,
			})
			.returning();

		if (effectiveRepoIds.length > 0) {
			await tx
				.insert(kbDocumentRepos)
				.values(effectiveRepoIds.map((rid) => ({ docId: doc.id, repoId: rid })))
				.onConflictDoNothing();
		}

		if (params.supersedesDocId) {
			await tx
				.update(kbDocuments)
				.set({ status: "retired", updatedAt: new Date() })
				.where(eq(kbDocuments.id, params.supersedesDocId));
		}

		return doc;
	});

	await getQueues().ingestKb.add("ingest_kb", { docId: created.id });

	await recordAuditEvent({
		actor: params.actor,
		action: "kb.uploaded",
		repoId: primaryRepoId,
		details: {
			docId: created.id,
			title: params.title,
			scope: params.scope,
			repoIds: effectiveRepoIds,
			category: params.category,
			status: params.status,
			supersedesDocId: params.supersedesDocId,
		},
	});

	return { ok: true, document: toKbDocumentDto(created, effectiveRepoIds) };
}

export async function updateKbDocument(
	id: string,
	input: PatchKbInput,
	actor: string,
): Promise<
	{ ok: true; document: KbDocumentDto } | { ok: false; status: 400 | 404; error: string }
> {
	const [existing] = await db.select().from(kbDocuments).where(eq(kbDocuments.id, id)).limit(1);
	if (!existing) return { ok: false, status: 404, error: "KB document not found" };

	const nextScope = input.scope ?? existing.scope;
	const shouldUpdateRepos =
		input.repoIds !== undefined || input.repoId !== undefined || nextScope === "org";

	const currentLinks = await db
		.select({ repoId: kbDocumentRepos.repoId })
		.from(kbDocumentRepos)
		.where(eq(kbDocumentRepos.docId, id));

	const nextRepoIds = shouldUpdateRepos
		? nextScope === "org"
			? []
			: normalizeRepoIds(input.repoId, input.repoIds)
		: normalizeRepoIds(
				existing.repoId,
				currentLinks.map((l) => l.repoId),
			);

	if (shouldUpdateRepos && nextScope !== "org" && nextRepoIds.length === 0) {
		return {
			ok: false,
			status: 400,
			error: "Select at least one repository for repo or service-scoped documents",
		};
	}

	const { repoId: _ignoredRepoId, repoIds: _ignoredRepoIds, ...docUpdates } = input;

	const updated = await db.transaction(async (tx) => {
		const [doc] = await tx
			.update(kbDocuments)
			.set({
				...docUpdates,
				...(shouldUpdateRepos ? { repoId: nextRepoIds[0] ?? null } : {}),
				updatedAt: new Date(),
			})
			.where(eq(kbDocuments.id, id))
			.returning();

		if (shouldUpdateRepos) {
			await tx.delete(kbDocumentRepos).where(eq(kbDocumentRepos.docId, id));
			if (nextRepoIds.length > 0) {
				await tx
					.insert(kbDocumentRepos)
					.values(nextRepoIds.map((rid) => ({ docId: id, repoId: rid })))
					.onConflictDoNothing();
			}
		}

		return doc;
	});

	await recordAuditEvent({
		actor,
		action: input.status === "retired" ? "kb.retired" : "kb.updated",
		repoId: updated.repoId,
		details: {
			docId: id,
			title: updated.title,
			changes: { ...input, ...(shouldUpdateRepos ? { repoIds: nextRepoIds } : {}) },
		},
	});

	return { ok: true, document: toKbDocumentDto(updated, nextRepoIds) };
}
