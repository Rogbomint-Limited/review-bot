import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/index.js";
import { auditLogs, prStates, repos, reviewFindings } from "../db/schema.js";
import { registerAuditRoutes } from "../domains/audit/index.js";
import { requireAdminAuth } from "../domains/auth/index.js";
import { registerKbRoutes } from "../domains/knowledge-base/index.js";
import {
	enqueueNotificationsForEvent,
	registerNotificationRoutes,
} from "../domains/notifications/index.js";
import { registerRepoRoutes } from "../domains/repos/index.js";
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
		await registerKbRoutes(instance);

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
