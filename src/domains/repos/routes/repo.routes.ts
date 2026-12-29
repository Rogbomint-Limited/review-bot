import type { FastifyInstance } from "fastify";
import { toRepoDto } from "../dtos/repo.dto.js";
import {
	addRepoDependency,
	createRepo,
	deleteRepo,
	listRepoDependencies,
	listRepos,
	removeRepoDependency,
	updateRepo,
} from "../services/repo.service.js";
import {
	createDependencySchema,
	createRepoSchema,
	patchRepoSchema,
} from "../validators/repo.validator.js";

export async function registerRepoRoutes(instance: FastifyInstance): Promise<void> {
	instance.get("/admin/api/repos", async () => {
		const rows = await listRepos();
		return rows.map(toRepoDto);
	});

	instance.post("/admin/api/repos", async (request, reply) => {
		const body = createRepoSchema.parse(request.body);
		const created = await createRepo(body, request.adminUser?.email ?? "admin");
		return reply.code(201).send(toRepoDto(created));
	});

	instance.patch("/admin/api/repos/:id", async (request, reply) => {
		const { id } = request.params as { id: string };
		const body = patchRepoSchema.parse(request.body);
		const updated = await updateRepo(id, body, request.adminUser?.email ?? "admin");
		if (!updated) return reply.code(404).send({ error: "Repo not found" });
		return toRepoDto(updated);
	});

	instance.delete("/admin/api/repos/:id", async (request, reply) => {
		const { id } = request.params as { id: string };
		const deleted = await deleteRepo(id, request.adminUser?.email ?? "admin");
		if (!deleted) return reply.code(404).send({ error: "Repo not found" });
		return { ok: true };
	});

	instance.get("/admin/api/repos/:id/dependencies", async (request) => {
		const { id } = request.params as { id: string };
		return listRepoDependencies(id);
	});

	instance.post("/admin/api/repos/:id/dependencies", async (request, reply) => {
		const { id } = request.params as { id: string };
		const body = createDependencySchema.parse(request.body);
		const created = await addRepoDependency(id, body);
		return reply.code(201).send(created);
	});

	instance.delete("/admin/api/repos/:id/dependencies/:depId", async (request) => {
		const { id, depId } = request.params as { id: string; depId: string };
		await removeRepoDependency(id, depId);
		return { ok: true };
	});
}
