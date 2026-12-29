import { and, desc, eq } from "drizzle-orm";
import { db } from "../../../db/index.js";
import { encryptSecret } from "../../../lib/crypto.js";
import { recordAuditEvent } from "../../audit/index.js";
import { repoDependencies, repos, type RepoDependencyRow, type RepoRow } from "../schema.js";
import type { RepoDependencyWithTarget } from "../types/repo.types.js";
import type {
	CreateDependencyInput,
	CreateRepoInput,
	PatchRepoInput,
} from "../validators/repo.validator.js";

export async function listRepos(): Promise<RepoRow[]> {
	return db.select().from(repos).orderBy(desc(repos.createdAt));
}

export async function getRepoById(id: string): Promise<RepoRow | null> {
	const [row] = await db.select().from(repos).where(eq(repos.id, id)).limit(1);
	return row ?? null;
}

export async function getRepoByFullName(
	provider: RepoRow["provider"],
	fullName: string,
): Promise<RepoRow | null> {
	const [row] = await db
		.select()
		.from(repos)
		.where(and(eq(repos.provider, provider), eq(repos.fullName, fullName)))
		.limit(1);
	return row ?? null;
}

export async function createRepo(input: CreateRepoInput, actor: string): Promise<RepoRow> {
	const [created] = await db
		.insert(repos)
		.values({
			provider: input.provider,
			externalId: input.externalId,
			fullName: input.fullName,
			installationId: input.installationId ?? null,
			credentialsEnc: input.token ? encryptSecret(JSON.stringify({ token: input.token })) : null,
			watchedBranches: input.watchedBranches,
			ignoredPaths: input.ignoredPaths,
			policyInstructions: input.policyInstructions,
			requireLinkedIssue: input.requireLinkedIssue,
			defaultModelProfile: input.defaultModelProfile,
			isActive: input.isActive,
		})
		.returning();

	await recordAuditEvent({
		actor,
		action: "repo.created",
		repoId: created.id,
		details: { fullName: created.fullName, provider: created.provider },
	});

	return created;
}

export async function updateRepo(
	id: string,
	input: PatchRepoInput,
	actor: string,
): Promise<RepoRow | null> {
	const update: Record<string, unknown> = { updatedAt: new Date() };
	if (input.provider !== undefined) update.provider = input.provider;
	if (input.externalId !== undefined) update.externalId = input.externalId;
	if (input.fullName !== undefined) update.fullName = input.fullName;
	if (input.installationId !== undefined) update.installationId = input.installationId;
	if (input.token !== undefined) {
		update.credentialsEnc = input.token
			? encryptSecret(JSON.stringify({ token: input.token }))
			: null;
	}
	if (input.watchedBranches !== undefined) update.watchedBranches = input.watchedBranches;
	if (input.ignoredPaths !== undefined) update.ignoredPaths = input.ignoredPaths;
	if (input.policyInstructions !== undefined) update.policyInstructions = input.policyInstructions;
	if (input.requireLinkedIssue !== undefined) update.requireLinkedIssue = input.requireLinkedIssue;
	if (input.defaultModelProfile !== undefined)
		update.defaultModelProfile = input.defaultModelProfile;
	if (input.isActive !== undefined) update.isActive = input.isActive;

	const [updated] = await db.update(repos).set(update).where(eq(repos.id, id)).returning();
	if (!updated) return null;

	await recordAuditEvent({
		actor,
		action: "repo.updated",
		repoId: updated.id,
		details: { fields: Object.keys(input) },
	});

	return updated;
}

export async function deleteRepo(id: string, actor: string): Promise<RepoRow | null> {
	const [deleted] = await db.delete(repos).where(eq(repos.id, id)).returning();
	if (!deleted) return null;

	await recordAuditEvent({
		actor,
		action: "repo.deleted",
		details: { repoId: id, fullName: deleted.fullName },
	});

	return deleted;
}

export async function listRepoDependencies(
	sourceRepoId: string,
): Promise<RepoDependencyWithTarget[]> {
	return db
		.select({
			id: repoDependencies.id,
			sourceRepoId: repoDependencies.sourceRepoId,
			targetRepoId: repoDependencies.targetRepoId,
			targetFullName: repos.fullName,
			relationship: repoDependencies.relationship,
			contractHint: repoDependencies.contractHint,
			createdAt: repoDependencies.createdAt,
		})
		.from(repoDependencies)
		.innerJoin(repos, eq(repos.id, repoDependencies.targetRepoId))
		.where(eq(repoDependencies.sourceRepoId, sourceRepoId));
}

export async function addRepoDependency(
	sourceRepoId: string,
	input: CreateDependencyInput,
): Promise<RepoDependencyRow> {
	const [created] = await db
		.insert(repoDependencies)
		.values({
			sourceRepoId,
			targetRepoId: input.targetRepoId,
			relationship: input.relationship,
			contractHint: input.contractHint,
		})
		.returning();
	return created;
}

export async function removeRepoDependency(sourceRepoId: string, depId: string): Promise<void> {
	await db
		.delete(repoDependencies)
		.where(and(eq(repoDependencies.id, depId), eq(repoDependencies.sourceRepoId, sourceRepoId)));
}
