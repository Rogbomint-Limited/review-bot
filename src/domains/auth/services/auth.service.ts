import type { FastifyReply, FastifyRequest } from "fastify";
import { getEnv } from "../../../config/env.js";
import { decryptSecret, encryptSecret, safeEqual } from "../../../lib/crypto.js";
import type { AdminUser, OAuthStatePayload, SessionPayload } from "../types/auth.types.js";

declare module "fastify" {
	interface FastifyRequest {
		adminUser?: AdminUser;
	}
}

export const SESSION_COOKIE_NAME = "pr_bot_session";
export const OAUTH_STATE_COOKIE_NAME = "pr_bot_oauth_state";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function getSessionKey(): string {
	const env = getEnv();
	return env.SESSION_SECRET || env.ENCRYPTION_KEY || "";
}

export function createSessionToken(user: AdminUser, key?: string): string {
	const payload: SessionPayload = { user, exp: Date.now() + SESSION_TTL_MS };
	return encryptSecret(JSON.stringify(payload), key || getSessionKey());
}

export function verifySessionToken(token: string, key?: string): AdminUser | null {
	try {
		const raw = decryptSecret(token, key || getSessionKey());
		const parsed = JSON.parse(raw) as SessionPayload;
		if (!parsed?.user?.id || !parsed.exp || Date.now() > parsed.exp) {
			return null;
		}
		return parsed.user;
	} catch {
		return null;
	}
}

export function isEmailAllowed(email: string, allowlist: string[], isProduction: boolean): boolean {
	const normalized = email.trim().toLowerCase();
	if (!normalized) return false;
	if (allowlist.length === 0) {
		return !isProduction;
	}
	return allowlist.some((entry) => entry.trim().toLowerCase() === normalized);
}

export function isGithubUserAllowed(params: {
	login: string;
	email: string;
	orgs: string[];
	allowedLogins: string[];
	allowedOrgs: string[];
	allowedEmails: string[];
	isProduction: boolean;
}): boolean {
	const hasAnyAllowlist =
		params.allowedLogins.length > 0 ||
		params.allowedOrgs.length > 0 ||
		params.allowedEmails.length > 0;

	if (!hasAnyAllowlist) {
		return !params.isProduction;
	}

	const loginLower = params.login.toLowerCase();
	const emailLower = params.email.toLowerCase();
	const orgsLower = new Set(params.orgs.map((o) => o.toLowerCase()));

	if (params.allowedLogins.some((l) => l.toLowerCase() === loginLower)) return true;
	if (emailLower && params.allowedEmails.some((e) => e.toLowerCase() === emailLower)) return true;
	if (params.allowedOrgs.some((o) => orgsLower.has(o.toLowerCase()))) return true;
	return false;
}

export function extractAuthenticatedUser(request: FastifyRequest): AdminUser | null {
	const env = getEnv();

	// 1. Check Authorization: Bearer <ADMIN_TOKEN> for headless API/CI calls
	const authHeader = request.headers.authorization;
	if (authHeader?.startsWith("Bearer ") && env.ADMIN_TOKEN) {
		const token = authHeader.slice("Bearer ".length).trim();
		if (safeEqual(token, env.ADMIN_TOKEN)) {
			return {
				id: "api-token",
				email: "api-token@local",
				name: "API Token",
				provider: "token",
			};
		}
	}

	// 2. Check signed/encrypted HttpOnly session cookie
	const sessionCookie = request.cookies?.[SESSION_COOKIE_NAME];
	if (sessionCookie) {
		return verifySessionToken(sessionCookie);
	}

	return null;
}

export async function requireAdminAuth(
	request: FastifyRequest,
	reply: FastifyReply,
): Promise<void> {
	const user = extractAuthenticatedUser(request);
	if (!user) {
		return reply.code(401).send({ error: "Authentication required" });
	}
	request.adminUser = user;
}

export function setSessionCookie(reply: FastifyReply, user: AdminUser): void {
	const env = getEnv();
	const token = createSessionToken(user);
	reply.setCookie(SESSION_COOKIE_NAME, token, {
		path: "/",
		httpOnly: true,
		sameSite: "lax",
		secure: env.NODE_ENV === "production",
		maxAge: Math.floor(SESSION_TTL_MS / 1000),
	});
}

export function setOAuthStateCookie(reply: FastifyReply, payload: OAuthStatePayload): void {
	const env = getEnv();
	const token = encryptSecret(JSON.stringify(payload), getSessionKey());
	reply.setCookie(OAUTH_STATE_COOKIE_NAME, token, {
		path: "/",
		httpOnly: true,
		sameSite: "lax",
		secure: env.NODE_ENV === "production",
		maxAge: 600,
	});
}

export function readOAuthStateCookie(request: FastifyRequest): OAuthStatePayload | null {
	const raw = request.cookies?.[OAUTH_STATE_COOKIE_NAME];
	if (!raw) return null;
	try {
		const parsed = JSON.parse(decryptSecret(raw, getSessionKey())) as OAuthStatePayload;
		if (!parsed.exp || Date.now() > parsed.exp) return null;
		return parsed;
	} catch {
		return null;
	}
}
