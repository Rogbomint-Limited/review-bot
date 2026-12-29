import { describe, expect, it, vi } from "vitest";
import { db } from "../../../src/db/index.js";
import {
	normalizeRepoIds,
	retrieveActiveKbChunks,
} from "../../../src/domains/knowledge-base/index.js";

describe("multi-repo knowledge base sharing", () => {
	it("normalizes and deduplicates legacy repoId with repoIds", () => {
		expect(normalizeRepoIds("repo-a", ["repo-b", "repo-a", " ", "repo-c"])).toEqual([
			"repo-b",
			"repo-a",
			"repo-c",
		]);
		expect(normalizeRepoIds(null, [])).toEqual([]);
		expect(normalizeRepoIds("repo-only", undefined)).toEqual(["repo-only"]);
	});

	it("scopes KB retrieval queries across org, legacy repo_id, and kb_document_repos", async () => {
		const capturedQueries: string[] = [];
		const executeSpy = vi.spyOn(db, "execute").mockImplementation(async (query: any) => {
			const chunks: string[] = [];
			const collect = (node: any) => {
				if (!node) return;
				if (typeof node === "string") {
					chunks.push(node);
					return;
				}
				if (Array.isArray(node.value)) {
					chunks.push(...node.value.map(String));
				}
				if (Array.isArray(node.queryChunks)) {
					for (const q of node.queryChunks) collect(q);
				}
			};
			collect(query);
			capturedQueries.push(chunks.join(" "));

			if (capturedQueries.length === 1) {
				return { rows: [{ "?column?": 1 }] } as any;
			}
			return {
				rows: [
					{
						chunk_id: "c1",
						doc_id: "d1",
						title: "Shared Auth Spec",
						category: "architecture",
						scope: "service",
						heading_or_page: "Tokens",
						content: "Verify JWT signature",
						score: 1.0,
					},
				],
			} as any;
		});

		try {
			const results = await retrieveActiveKbChunks({
				queryText: "auth token",
				repoId: "11111111-1111-1111-1111-111111111111",
				limit: 5,
			});

			expect(results).toHaveLength(1);
			expect(results[0].title).toBe("Shared Auth Spec");
			expect(capturedQueries.length).toBeGreaterThanOrEqual(2);
			for (const q of capturedQueries) {
				expect(q).toContain("kb_document_repos");
				expect(q).toContain("d.scope = 'org'");
				expect(q).toContain("d.repo_id =");
			}
		} finally {
			executeSpy.mockRestore();
		}
	});
});
