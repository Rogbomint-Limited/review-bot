import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetEnvCache } from "../src/config/env.js";
import { buildApp } from "../src/server.js";

describe("API server smoke tests", () => {
	let app: Awaited<ReturnType<typeof buildApp>>["app"];

	beforeAll(async () => {
		process.env.ADMIN_TOKEN = "test-admin-token-123";
		process.env.NODE_ENV = "test";
		resetEnvCache();
		({ app } = await buildApp());
		await app.ready();
	});

	afterAll(async () => {
		await app.close();
	});

	it("returns 200 on /health", async () => {
		const res = await app.inject({ method: "GET", url: "/health" });
		expect(res.statusCode).toBe(200);
		expect(res.json()).toMatchObject({ status: "ok", service: "pr-review-bot" });
	});

	it("returns auth providers config with default and custom APP_NAME", async () => {
		const res = await app.inject({ method: "GET", url: "/admin/api/auth/providers" });
		expect(res.statusCode).toBe(200);
		expect(res.json()).toMatchObject({ tokenEnabled: true, appName: "PR Review Bot" });

		process.env.APP_NAME = "Acme Review Bot";
		resetEnvCache();
		try {
			const customRes = await app.inject({ method: "GET", url: "/admin/api/auth/providers" });
			expect(customRes.statusCode).toBe(200);
			expect(customRes.json()).toMatchObject({ tokenEnabled: true, appName: "Acme Review Bot" });
		} finally {
			delete process.env.APP_NAME;
			resetEnvCache();
		}
	});

	it("rejects unauthenticated requests to /admin/api/repos", async () => {
		const res = await app.inject({ method: "GET", url: "/admin/api/repos" });
		expect(res.statusCode).toBe(401);
	});

	it("accepts Bearer ADMIN_TOKEN on /admin/api/auth/me", async () => {
		const res = await app.inject({
			method: "GET",
			url: "/admin/api/auth/me",
			headers: { authorization: "Bearer test-admin-token-123" },
		});
		expect(res.statusCode).toBe(200);
		expect(res.json()).toMatchObject({
			authenticated: true,
			user: { provider: "token" },
		});
	});
});
