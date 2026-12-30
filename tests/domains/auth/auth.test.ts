import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	createSessionToken,
	isEmailAllowed,
	isGithubUserAllowed,
	verifySessionToken,
} from "../../../src/domains/auth/index.js";

describe("admin OIDC / GitHub OAuth helpers", () => {
	it("signs and verifies session tokens", () => {
		const key = crypto.randomBytes(32).toString("base64");
		const user = {
			id: "42",
			email: "alice@example.com",
			name: "Alice",
			provider: "github" as const,
		};
		const token = createSessionToken(user, key);
		expect(verifySessionToken(token, key)).toEqual(user);
		expect(verifySessionToken(token, crypto.randomBytes(32).toString("base64"))).toBeNull();
	});

	it("enforces email and GitHub allowlists", () => {
		expect(isEmailAllowed("alice@company.com", ["alice@company.com"], true)).toBe(true);
		expect(isEmailAllowed("bob@company.com", ["alice@company.com"], true)).toBe(false);
		expect(isEmailAllowed("bob@company.com", [], true)).toBe(false);
		expect(isEmailAllowed("bob@company.com", [], false)).toBe(true);

		expect(
			isGithubUserAllowed({
				login: "octocat",
				email: "octo@github.com",
				orgs: ["my-org"],
				allowedLogins: [],
				allowedOrgs: ["my-org"],
				allowedEmails: [],
				isProduction: true,
			}),
		).toBe(true);

		expect(
			isGithubUserAllowed({
				login: "stranger",
				email: "stranger@other.com",
				orgs: ["other-org"],
				allowedLogins: ["octocat"],
				allowedOrgs: ["my-org"],
				allowedEmails: [],
				isProduction: true,
			}),
		).toBe(false);
	});
});
