import { and, desc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/index.js";
import {
	auditLogs,
	kbChunks,
	kbDocumentRepos,
	kbDocuments,
	prStates,
	repos,
	reviewFindings,
} from "../db/schema.js";
import { registerAuditRoutes } from "../domains/audit/index.js";
import { requireAdminAuth } from "../domains/auth/index.js";
import {
	enqueueNotificationsForEvent,
	registerNotificationRoutes,
} from "../domains/notifications/index.js";
import { registerRepoRoutes } from "../domains/repos/index.js";
import { parseDocumentBuffer } from "../kb/parser.js";
import { normalizeRepoIds } from "../kb/retriever.js";
import { hashContent } from "../lib/crypto.js";
import { getQueues } from "../queue/queues.js";

const overrideSchema = z.object({
	decision: z
		.enum(["approved", "changes_requested", "requires_verification", "overridden"])
		.optional(),
	findingId: z.string().uuid().optional(),
	findingStatus: z.enum(["open", "resolved", "withdrawn", "overridden_by_admin"]).optional(),
	reason: z.string().min(1).default("Admin override"),
});

export async function registerAdminRoutes(app: FastifyInstance): Promise<void> {
	app.register(async function adminApiPlugin(instance) {
		instance.addHook("preHandler", requireAdminAuth);

		await registerRepoRoutes(instance);
		await registerNotificationRoutes(instance);
		await registerAuditRoutes(instance);

		// ── Knowledge Base ───────────────────────────────────────────────────────
		instance.get("/admin/api/kb", async () => {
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
			return docs.map(({ rawContent, ...rest }) => ({
				...rest,
				repoIds: normalizeRepoIds(rest.repoId, repoLinksMap.get(rest.id)),
				preview: rawContent.slice(0, 240),
				chunkCount: countMap.get(rest.id) ?? 0,
			}));
		});

		instance.post("/admin/api/kb", async (request, reply) => {
			let title = "";
			let scope: "org" | "repo" | "service" = "org";
			let repoId: string | null = null;
			const repoIds: string[] = [];
			let category: "prd" | "policy" | "architecture" | "convention" | "pricing" | "admin_note" =
				"policy";
			let status: "draft" | "active" | "retired" = "active";
			let supersedesDocId: string | null = null;
			let filename = "note.md";
			let rawContent = "";

			if (request.isMultipart()) {
				const parts = request.parts();
				for await (const part of parts) {
					if (part.type === "file") {
						filename = part.filename || filename;
						const buf = await part.toBuffer();
						const parsed = await parseDocumentBuffer(buf, filename, part.mimetype);
						rawContent = parsed.fullText;
					} else {
						const val = String(part.value ?? "").trim();
						if (part.fieldname === "title") title = val;
						if (part.fieldname === "scope" && ["org", "repo", "service"].includes(val)) {
							scope = val as typeof scope;
						}
						if (part.fieldname === "repoId") repoId = val || null;
						if (part.fieldname === "repoIds" && val) {
							try {
								const parsed = JSON.parse(val);
								if (Array.isArray(parsed)) {
									for (const item of parsed) {
										if (typeof item === "string" && item.trim()) repoIds.push(item.trim());
									}
								} else {
									repoIds.push(val);
								}
							} catch {
								for (const item of val.split(",")) {
									if (item.trim()) repoIds.push(item.trim());
								}
							}
						}
						if (
							part.fieldname === "category" &&
							["prd", "policy", "architecture", "convention", "pricing", "admin_note"].includes(val)
						) {
							category = val as typeof category;
						}
						if (part.fieldname === "status" && ["draft", "active", "retired"].includes(val)) {
							status = val as typeof status;
						}
						if (part.fieldname === "supersedesDocId") supersedesDocId = val || null;
						if (part.fieldname === "content" && !rawContent) rawContent = val;
					}
				}
			} else {
				const jsonSchema = z.object({
					title: z.string().min(1),
					scope: z.enum(["org", "repo", "service"]).default("org"),
					repoId: z.string().uuid().nullable().optional(),
					repoIds: z.array(z.string().uuid()).optional(),
					category: z
						.enum(["prd", "policy", "architecture", "convention", "pricing", "admin_note"])
						.default("policy"),
					status: z.enum(["draft", "active", "retired"]).default("active"),
					supersedesDocId: z.string().uuid().nullable().optional(),
					sourceFilename: z.string().optional(),
					content: z.string().min(1),
				});
				const body = jsonSchema.parse(request.body);
				title = body.title;
				scope = body.scope;
				repoId = body.repoId ?? null;
				if (body.repoIds) repoIds.push(...body.repoIds);
				category = body.category;
				status = body.status;
				supersedesDocId = body.supersedesDocId ?? null;
				filename = body.sourceFilename ?? "note.md";
				rawContent = body.content;
			}

			if (!title || !rawContent) {
				return reply.code(400).send({ error: "Both title and document content/file are required" });
			}

			const effectiveRepoIds = scope === "org" ? [] : normalizeRepoIds(repoId, repoIds);
			const primaryRepoId = effectiveRepoIds[0] ?? null;

			if (scope !== "org" && effectiveRepoIds.length === 0) {
				return reply
					.code(400)
					.send({ error: "Select at least one repository for repo or service-scoped documents" });
			}

			const created = await db.transaction(async (tx) => {
				const [doc] = await tx
					.insert(kbDocuments)
					.values({
						title,
						scope,
						repoId: primaryRepoId,
						category,
						status,
						supersedesDocId,
						sourceFilename: filename,
						contentHash: hashContent(rawContent),
						rawContent,
						createdBy: request.adminUser?.email ?? "admin",
					})
					.returning();

				if (effectiveRepoIds.length > 0) {
					await tx
						.insert(kbDocumentRepos)
						.values(effectiveRepoIds.map((rid) => ({ docId: doc.id, repoId: rid })))
						.onConflictDoNothing();
				}

				if (supersedesDocId) {
					await tx
						.update(kbDocuments)
						.set({ status: "retired", updatedAt: new Date() })
						.where(eq(kbDocuments.id, supersedesDocId));
				}

				return doc;
			});

			await getQueues().ingestKb.add("ingest_kb", { docId: created.id });

			await db.insert(auditLogs).values({
				actor: request.adminUser?.email ?? "admin",
				action: "kb.uploaded",
				repoId: primaryRepoId,
				details: {
					docId: created.id,
					title,
					scope,
					repoIds: effectiveRepoIds,
					category,
					status,
					supersedesDocId,
				},
			});

			const { rawContent: _raw, ...safe } = created;
			return reply.code(201).send({ ...safe, repoIds: effectiveRepoIds });
		});

		instance.patch("/admin/api/kb/:id", async (request, reply) => {
			const { id } = request.params as { id: string };
			const body = z
				.object({
					title: z.string().min(1).optional(),
					scope: z.enum(["org", "repo", "service"]).optional(),
					repoId: z.string().uuid().nullable().optional(),
					repoIds: z.array(z.string().uuid()).optional(),
					status: z.enum(["draft", "active", "retired"]).optional(),
					category: z
						.enum(["prd", "policy", "architecture", "convention", "pricing", "admin_note"])
						.optional(),
					supersedesDocId: z.string().uuid().nullable().optional(),
				})
				.parse(request.body);

			const [existing] = await db.select().from(kbDocuments).where(eq(kbDocuments.id, id)).limit(1);
			if (!existing) return reply.code(404).send({ error: "KB document not found" });

			const nextScope = body.scope ?? existing.scope;
			const shouldUpdateRepos =
				body.repoIds !== undefined || body.repoId !== undefined || nextScope === "org";

			const currentLinks = await db
				.select({ repoId: kbDocumentRepos.repoId })
				.from(kbDocumentRepos)
				.where(eq(kbDocumentRepos.docId, id));

			const nextRepoIds = shouldUpdateRepos
				? nextScope === "org"
					? []
					: normalizeRepoIds(body.repoId, body.repoIds)
				: normalizeRepoIds(
						existing.repoId,
						currentLinks.map((l) => l.repoId),
					);

			if (shouldUpdateRepos && nextScope !== "org" && nextRepoIds.length === 0) {
				return reply
					.code(400)
					.send({ error: "Select at least one repository for repo or service-scoped documents" });
			}

			const { repoId: _ignoredRepoId, repoIds: _ignoredRepoIds, ...docUpdates } = body;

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

			await db.insert(auditLogs).values({
				actor: request.adminUser?.email ?? "admin",
				action: body.status === "retired" ? "kb.retired" : "kb.updated",
				repoId: updated.repoId,
				details: {
					docId: id,
					title: updated.title,
					changes: { ...body, ...(shouldUpdateRepos ? { repoIds: nextRepoIds } : {}) },
				},
			});

			const { rawContent: _raw, ...safe } = updated;
			return { ...safe, repoIds: nextRepoIds };
		});

		// ── Pull Requests Monitor ────────────────────────────────────────────────
		instance.get("/admin/api/prs", async () => {
			const rows = await db
				.select({
					id: prStates.id,
					repoId: prStates.repoId,
					repoFullName: repos.fullName,
					prNumber: prStates.prNumber,
					title: prStates.title,
					author: prStates.author,
					prUrl: prStates.prUrl,
					targetBranch: prStates.targetBranch,
					headSha: prStates.headSha,
					lastReviewedSha: prStates.lastReviewedSha,
					linkedIssues: prStates.linkedIssues,
					latestDecision: prStates.latestDecision,
					ciState: prStates.ciState,
					modelProfile: prStates.modelProfile,
					summaryMd: prStates.summaryMd,
					updatedAt: prStates.updatedAt,
				})
				.from(prStates)
				.innerJoin(repos, eq(repos.id, prStates.repoId))
				.orderBy(desc(prStates.updatedAt))
				.limit(200);

			const allFindings = await db.select().from(reviewFindings);
			const findingsByPr = new Map<string, typeof allFindings>();
			for (const f of allFindings) {
				const list = findingsByPr.get(f.prStateId) ?? [];
				list.push(f);
				findingsByPr.set(f.prStateId, list);
			}

			return rows.map((row) => {
				const findings = findingsByPr.get(row.id) ?? [];
				const openBlockers = findings.filter(
					(f) => f.status === "open" && f.severity === "blocker",
				).length;
				return { ...row, openBlockers, findings };
			});
		});

		instance.post("/admin/api/prs/:repoId/:prNumber/rereview", async (request, reply) => {
			const { repoId, prNumber } = request.params as {
				repoId: string;
				prNumber: string;
			};
			const num = Number(prNumber);
			if (!Number.isInteger(num) || num <= 0) {
				return reply.code(400).send({ error: "Invalid PR number" });
			}
			const jobId = `manual-review-${repoId}-${num}-${Date.now()}`;
			await getQueues().reviewPr.add(
				"review_pr",
				{
					repoId,
					prNumber: num,
					manual: true,
					triggeredBy: request.adminUser?.email ?? "admin",
				},
				{ jobId },
			);

			await db.insert(auditLogs).values({
				actor: request.adminUser?.email ?? "admin",
				action: "manual_rereview",
				repoId,
				prNumber: num,
				details: { jobId },
			});

			return reply.code(202).send({ ok: true, jobId });
		});

		instance.post("/admin/api/prs/:repoId/:prNumber/override", async (request, reply) => {
			const { repoId, prNumber } = request.params as {
				repoId: string;
				prNumber: string;
			};
			const num = Number(prNumber);
			const body = overrideSchema.parse(request.body);

			const [state] = await db
				.select()
				.from(prStates)
				.where(and(eq(prStates.repoId, repoId), eq(prStates.prNumber, num)))
				.limit(1);

			if (!state) return reply.code(404).send({ error: "PR state not found" });

			if (body.findingId && body.findingStatus) {
				await db
					.update(reviewFindings)
					.set({ status: body.findingStatus, updatedAt: new Date() })
					.where(eq(reviewFindings.id, body.findingId));
			}

			const nextDecision = body.decision ?? "overridden";
			await db
				.update(prStates)
				.set({ latestDecision: nextDecision, updatedAt: new Date() })
				.where(eq(prStates.id, state.id));

			await db.insert(auditLogs).values({
				actor: request.adminUser?.email ?? "admin",
				action: "decision.overridden",
				repoId,
				prNumber: num,
				details: body,
			});

			const [repoRow] = await db.select().from(repos).where(eq(repos.id, repoId)).limit(1);
			if (repoRow) {
				await enqueueNotificationsForEvent(repoId, {
					event: "review.overridden",
					repo: repoRow.fullName,
					pr_number: num,
					pr_url: state.prUrl,
					branch: state.targetBranch,
					decision: nextDecision,
					linked_issue: state.linkedIssues[0]?.id ?? null,
					blocker_count: 0,
					summary: `Overridden by ${request.adminUser?.name ?? "Admin"}: ${body.reason}`,
					timestamp: new Date().toISOString(),
				});
			}

			return { ok: true, decision: nextDecision };
		});
	});
}
