import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import * as oidc from "openid-client";
import { getEnv, hasGithubOAuthConfig, hasOidcConfig } from "../../../config/env.js";
import { safeEqual } from "../../../lib/crypto.js";
import { logger } from "../../../lib/logger.js";
import type { AuthMeDto, AuthProvidersDto } from "../dtos/auth.dto.js";
import {
	extractAuthenticatedUser,
	isEmailAllowed,
	isGithubUserAllowed,
	OAUTH_STATE_COOKIE_NAME,
	readOAuthStateCookie,
	SESSION_COOKIE_NAME,
	setOAuthStateCookie,
	setSessionCookie,
} from "../services/auth.service.js";
import { githubCallbackQuerySchema } from "../validators/auth.validator.js";

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
	let oidcConfigPromise: Promise<oidc.Configuration> | null = null;

	const getOidcConfig = () => {
		if (!oidcConfigPromise) {
			const env = getEnv();
			oidcConfigPromise = oidc.discovery(
				new URL(env.OIDC_ISSUER_URL),
				env.OIDC_CLIENT_ID,
				env.OIDC_CLIENT_SECRET,
			);
		}
		return oidcConfigPromise;
	};

	app.get("/admin/api/auth/providers", async (): Promise<AuthProvidersDto> => {
		const env = getEnv();
		return {
			oidc: hasOidcConfig(env),
			github: hasGithubOAuthConfig(env),
			tokenEnabled: Boolean(env.ADMIN_TOKEN),
			appName: env.APP_NAME,
		};
	});

	app.get("/admin/api/auth/me", async (request, reply) => {
		const user = extractAuthenticatedUser(request);
		if (!user) {
			return reply.code(401).send({ authenticated: false } satisfies AuthMeDto);
		}
		return { authenticated: true, user } satisfies AuthMeDto;
	});

	app.post("/admin/api/auth/logout", async (_request, reply) => {
		reply.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
		reply.clearCookie(OAUTH_STATE_COOKIE_NAME, { path: "/" });
		return { ok: true };
	});

	// OIDC login
	app.get("/admin/api/auth/login/oidc", async (_request, reply) => {
		const env = getEnv();
		if (!hasOidcConfig(env)) {
			return reply.code(404).send({ error: "OIDC is not configured" });
		}
		const config = await getOidcConfig();
		const state = oidc.randomState();
		const nonce = oidc.randomNonce();
		const codeVerifier = oidc.randomPKCECodeVerifier();
		const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);

		setOAuthStateCookie(reply, {
			provider: "oidc",
			state,
			nonce,
			codeVerifier,
			exp: Date.now() + 10 * 60 * 1000,
		});

		const authUrl = oidc.buildAuthorizationUrl(config, {
			redirect_uri: env.OIDC_REDIRECT_URI,
			scope: env.OIDC_SCOPES,
			state,
			nonce,
			code_challenge: codeChallenge,
			code_challenge_method: "S256",
		});

		return reply.redirect(authUrl.href);
	});

	app.get("/admin/api/auth/callback/oidc", async (request, reply) => {
		const env = getEnv();
		if (!hasOidcConfig(env)) {
			return reply.code(404).send({ error: "OIDC is not configured" });
		}
		const saved = readOAuthStateCookie(request);
		reply.clearCookie(OAUTH_STATE_COOKIE_NAME, { path: "/" });
		if (!saved || saved.provider !== "oidc" || !saved.codeVerifier) {
			return reply.code(400).send({ error: "Invalid or expired OIDC state" });
		}

		try {
			const config = await getOidcConfig();
			const currentUrl = new URL(request.url, env.APP_BASE_URL);
			const tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
				pkceCodeVerifier: saved.codeVerifier,
				expectedState: saved.state,
				expectedNonce: saved.nonce,
			});

			const claims = tokens.claims();
			const email = String(claims?.email ?? "");
			const name = String(claims?.name ?? claims?.preferred_username ?? email ?? "Admin");
			const sub = String(claims?.sub ?? email);

			if (!isEmailAllowed(email, env.ALLOWED_ADMIN_EMAILS, env.NODE_ENV === "production")) {
				logger.warn({ email }, "OIDC login rejected by allowlist");
				return reply.redirect(`${env.APP_BASE_URL}/admin/login?error=unauthorized`);
			}

			setSessionCookie(reply, {
				id: sub,
				email,
				name,
				provider: "oidc",
			});
			return reply.redirect(`${env.APP_BASE_URL}/admin/reviews`);
		} catch (err) {
			logger.error({ err }, "OIDC callback failed");
			return reply.redirect(`${env.APP_BASE_URL}/admin/login?error=oidc_failed`);
		}
	});

	// GitHub OAuth login
	app.get("/admin/api/auth/login/github", async (_request, reply) => {
		const env = getEnv();
		if (!hasGithubOAuthConfig(env)) {
			return reply.code(404).send({ error: "GitHub OAuth is not configured" });
		}
		const state = crypto.randomBytes(24).toString("base64url");
		setOAuthStateCookie(reply, {
			provider: "github",
			state,
			exp: Date.now() + 10 * 60 * 1000,
		});

		const params = new URLSearchParams({
			client_id: env.GITHUB_OAUTH_CLIENT_ID,
			redirect_uri: env.GITHUB_OAUTH_REDIRECT_URI,
			scope: "read:user user:email read:org",
			state,
		});
		return reply.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`);
	});

	app.get("/admin/api/auth/callback/github", async (request, reply) => {
		const env = getEnv();
		if (!hasGithubOAuthConfig(env)) {
			return reply.code(404).send({ error: "GitHub OAuth is not configured" });
		}
		const query = githubCallbackQuerySchema.parse(request.query ?? {});
		const saved = readOAuthStateCookie(request);
		reply.clearCookie(OAUTH_STATE_COOKIE_NAME, { path: "/" });

		if (
			!saved ||
			saved.provider !== "github" ||
			!query.code ||
			!query.state ||
			!safeEqual(query.state, saved.state)
		) {
			return reply.redirect(`${env.APP_BASE_URL}/admin/login?error=invalid_state`);
		}

		try {
			const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
				method: "POST",
				headers: {
					accept: "application/json",
					"content-type": "application/json",
				},
				body: JSON.stringify({
					client_id: env.GITHUB_OAUTH_CLIENT_ID,
					client_secret: env.GITHUB_OAUTH_CLIENT_SECRET,
					code: query.code,
					redirect_uri: env.GITHUB_OAUTH_REDIRECT_URI,
				}),
			});
			const tokenJson = (await tokenRes.json()) as { access_token?: string };
			if (!tokenJson.access_token) {
				return reply.redirect(`${env.APP_BASE_URL}/admin/login?error=token_exchange_failed`);
			}

			const ghHeaders = {
				authorization: `Bearer ${tokenJson.access_token}`,
				accept: "application/vnd.github+json",
				"user-agent": "pr-review-bot",
			};

			const [userRes, emailsRes, orgsRes] = await Promise.all([
				fetch("https://api.github.com/user", { headers: ghHeaders }),
				fetch("https://api.github.com/user/emails", { headers: ghHeaders }),
				fetch("https://api.github.com/user/orgs", { headers: ghHeaders }),
			]);

			const ghUser = (await userRes.json()) as {
				id: number;
				login: string;
				name?: string;
				email?: string;
				avatar_url?: string;
			};
			const ghEmails = (await emailsRes.json().catch(() => [])) as {
				email: string;
				primary?: boolean;
				verified?: boolean;
			}[];
			const ghOrgs = (await orgsRes.json().catch(() => [])) as {
				login: string;
			}[];

			const primaryEmail =
				(Array.isArray(ghEmails) && ghEmails.find((e) => e.primary && e.verified)?.email) ||
				ghUser.email ||
				"";
			const orgLogins = Array.isArray(ghOrgs) ? ghOrgs.map((o) => o.login) : [];

			const allowed = isGithubUserAllowed({
				login: ghUser.login,
				email: primaryEmail,
				orgs: orgLogins,
				allowedLogins: env.ALLOWED_GITHUB_LOGINS,
				allowedOrgs: env.ALLOWED_GITHUB_ORGS,
				allowedEmails: env.ALLOWED_ADMIN_EMAILS,
				isProduction: env.NODE_ENV === "production",
			});

			if (!allowed) {
				logger.warn(
					{ login: ghUser.login, primaryEmail, orgLogins },
					"GitHub OAuth login rejected by allowlist",
				);
				return reply.redirect(`${env.APP_BASE_URL}/admin/login?error=unauthorized`);
			}

			setSessionCookie(reply, {
				id: String(ghUser.id),
				email: primaryEmail || `${ghUser.login}@users.noreply.github.com`,
				name: ghUser.name || ghUser.login,
				provider: "github",
				avatarUrl: ghUser.avatar_url,
			});
			return reply.redirect(`${env.APP_BASE_URL}/admin/reviews`);
		} catch (err) {
			logger.error({ err }, "GitHub OAuth callback failed");
			return reply.redirect(`${env.APP_BASE_URL}/admin/login?error=github_failed`);
		}
	});
}
