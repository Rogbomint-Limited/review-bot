import { and, desc, eq } from "drizzle-orm";
import { db } from "../../../db/index.js";
import { getQueues } from "../../../queue/queues.js";
import { recordAuditEvent } from "../../audit/index.js";
import { enqueueNotificationsForEvent } from "../../notifications/index.js";
import { getRepoById, repos } from "../../repos/index.js";
import type { OverrideResponseDto, PrListItemDto } from "../dtos/review.dto.js";
import { prStates, reviewFindings } from "../schema.js";
import type { OverrideInput } from "../validators/review.validator.js";

export async function listPrReviews(): Promise<PrListItemDto[]> {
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
}

export async function enqueueManualRereview(params: {
	repoId: string;
	prNumber: number;
	actor: string;
}): Promise<{ ok: true; jobId: string }> {
	const jobId = `manual-review-${params.repoId}-${params.prNumber}-${Date.now()}`;
	await getQueues().reviewPr.add(
		"review_pr",
		{
			repoId: params.repoId,
			prNumber: params.prNumber,
			manual: true,
			triggeredBy: params.actor,
		},
		{ jobId },
	);

	await recordAuditEvent({
		actor: params.actor,
		action: "manual_rereview",
		repoId: params.repoId,
		prNumber: params.prNumber,
		details: { jobId },
	});

	return { ok: true, jobId };
}

export async function overridePrReview(params: {
	repoId: string;
	prNumber: number;
	input: OverrideInput;
	actorEmail: string;
	actorName: string;
}): Promise<OverrideResponseDto | null> {
	const [state] = await db
		.select()
		.from(prStates)
		.where(and(eq(prStates.repoId, params.repoId), eq(prStates.prNumber, params.prNumber)))
		.limit(1);

	if (!state) return null;

	if (params.input.findingId && params.input.findingStatus) {
		await db
			.update(reviewFindings)
			.set({ status: params.input.findingStatus, updatedAt: new Date() })
			.where(eq(reviewFindings.id, params.input.findingId));
	}

	const nextDecision = params.input.decision ?? "overridden";
	await db
		.update(prStates)
		.set({ latestDecision: nextDecision, updatedAt: new Date() })
		.where(eq(prStates.id, state.id));

	await recordAuditEvent({
		actor: params.actorEmail,
		action: "decision.overridden",
		repoId: params.repoId,
		prNumber: params.prNumber,
		details: params.input,
	});

	const repoRow = await getRepoById(params.repoId);
	if (repoRow) {
		await enqueueNotificationsForEvent(params.repoId, {
			event: "review.overridden",
			repo: repoRow.fullName,
			pr_number: params.prNumber,
			pr_url: state.prUrl,
			branch: state.targetBranch,
			decision: nextDecision,
			linked_issue: state.linkedIssues[0]?.id ?? null,
			blocker_count: 0,
			summary: `Overridden by ${params.actorName}: ${params.input.reason}`,
			timestamp: new Date().toISOString(),
		});
	}

	return { ok: true, decision: nextDecision };
}
