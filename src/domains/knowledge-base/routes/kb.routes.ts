import type { FastifyInstance } from "fastify";
import { parseDocumentBuffer } from "../services/kb-parser.js";
import { createKbDocument, listKbDocuments, updateKbDocument } from "../services/kb.service.js";
import type { KbCategory, KbScope, KbStatus } from "../types/kb.types.js";
import {
	createKbJsonSchema,
	kbCategorySchema,
	kbScopeSchema,
	kbStatusSchema,
	parseMultipartRepoIds,
	patchKbSchema,
} from "../validators/kb.validator.js";

export async function registerKbRoutes(instance: FastifyInstance): Promise<void> {
	instance.get("/admin/api/kb", async () => listKbDocuments());

	instance.post("/admin/api/kb", async (request, reply) => {
		let title = "";
		let scope: KbScope = "org";
		let repoId: string | null = null;
		const repoIds: string[] = [];
		let category: KbCategory = "policy";
		let status: KbStatus = "active";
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
					if (part.fieldname === "scope") {
						const parsed = kbScopeSchema.safeParse(val);
						if (parsed.success) scope = parsed.data;
					}
					if (part.fieldname === "repoId") repoId = val || null;
					if (part.fieldname === "repoIds") repoIds.push(...parseMultipartRepoIds(val));
					if (part.fieldname === "category") {
						const parsed = kbCategorySchema.safeParse(val);
						if (parsed.success) category = parsed.data;
					}
					if (part.fieldname === "status") {
						const parsed = kbStatusSchema.safeParse(val);
						if (parsed.success) status = parsed.data;
					}
					if (part.fieldname === "supersedesDocId") supersedesDocId = val || null;
					if (part.fieldname === "content" && !rawContent) rawContent = val;
				}
			}
		} else {
			const body = createKbJsonSchema.parse(request.body);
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

		const result = await createKbDocument({
			title,
			scope,
			repoId,
			repoIds,
			category,
			status,
			supersedesDocId,
			filename,
			rawContent,
			actor: request.adminUser?.email ?? "admin",
		});

		if (!result.ok) {
			return reply.code(result.status).send({ error: result.error });
		}
		return reply.code(201).send(result.document);
	});

	instance.patch("/admin/api/kb/:id", async (request, reply) => {
		const { id } = request.params as { id: string };
		const body = patchKbSchema.parse(request.body);
		const result = await updateKbDocument(id, body, request.adminUser?.email ?? "admin");
		if (!result.ok) {
			return reply.code(result.status).send({ error: result.error });
		}
		return result.document;
	});
}
