import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyGithubSignature } from "../../../src/integrations/git/github.adapter.js";

describe("GitHub webhook signature verification", () => {
	it("verifies HMAC-SHA256 signatures", () => {
		const secret = "top-secret";
		const body = Buffer.from(JSON.stringify({ action: "opened" }));
		const sig = `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;
		expect(verifyGithubSignature(secret, body, sig)).toBe(true);
		expect(verifyGithubSignature(secret, body, "sha256=bad")).toBe(false);
		expect(verifyGithubSignature("", body, sig)).toBe(false);
	});
});
