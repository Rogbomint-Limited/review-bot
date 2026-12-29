import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, hashContent } from "../../src/lib/crypto.js";

describe("crypto helpers", () => {
	it("round-trips AES-256-GCM encryption", () => {
		const key = crypto.randomBytes(32).toString("base64");
		const secret = JSON.stringify({ webhook_url: "https://hooks.slack.com/services/T/B/X" });
		const enc = encryptSecret(secret, key);
		expect(enc).toMatch(/^v1:/);
		expect(enc).not.toContain("hooks.slack.com");
		expect(decryptSecret(enc, key)).toBe(secret);
	});

	it("produces deterministic sha256 content hashes", () => {
		expect(hashContent("hello")).toBe(hashContent("hello"));
		expect(hashContent("hello")).not.toBe(hashContent("world"));
	});
});
