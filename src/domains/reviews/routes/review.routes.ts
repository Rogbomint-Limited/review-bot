import type { FastifyInstance } from "fastify";
import {
	enqueueManualRereview,
	listPrReviews,
	overridePrReview,
} from "../services/review-admin.service.js";
import { overrideSchema } from "../validators/review.validator.js";

export async function registerReviewRoutes(instance: FastifyInstance): Promise<void> {
	instance.get("/admin/api/prs", async () => listPrReviews());

	instance.post("/admin/api/prs/:repoId/:prNumber/rereview", async (request, reply) => {
		const { repoId, prNumber } = request.params as {
			repoId: string;
			prNumber: string;
		};
		const num = Number(prNumber);
		if (!Number.isInteger(num) || num <= 0) {
			return reply.code(400).send({ error: "Invalid PR number" });
		}
		const result = await enqueueManualRereview({
			repoId,
			prNumber: num,
			actor: request.adminUser?.email ?? "admin",
		});
		return reply.code(202).send(result);
	});

	instance.post("/admin/api/prs/:repoId/:prNumber/override", async (request, reply) => {
		const { repoId, prNumber } = request.params as {
			repoId: string;
			prNumber: string;
		};
		const num = Number(prNumber);
		if (!Number.isInteger(num) || num <= 0) {
			return reply.code(400).send({ error: "Invalid PR number" });
		}
		const body = overrideSchema.parse(request.body);
		const result = await overridePrReview({
			repoId,
			prNumber: num,
			input: body,
			actorEmail: request.adminUser?.email ?? "admin",
			actorName: request.adminUser?.name ?? "Admin",
		});
		if (!result) return reply.code(404).send({ error: "PR state not found" });
		return result;
	});
}
