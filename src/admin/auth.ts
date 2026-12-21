import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import * as oidc from 'openid-client';
import { decryptSecret, encryptSecret, safeEqual } from '../config/crypto.js';
import { getEnv, hasGithubOAuthConfig, hasOidcConfig } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  provider: 'oidc' | 'github' | 'token';
  avatarUrl?: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    adminUser?: AdminUser;
  }
}

export const SESSION_COOKIE_NAME = 'pr_bot_session';
const OAUTH_STATE_COOKIE_NAME = 'pr_bot_oauth_state';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

interface SessionPayload {
  user: AdminUser;
  exp: number;
}

interface OAuthStatePayload {
  provider: 'oidc' | 'github';
  state: string;
  nonce?: string;
  codeVerifier?: string;
  exp: number;
}

function getSessionKey(): string {
  const env = getEnv();
  return env.SESSION_SECRET || env.ENCRYPTION_KEY || '';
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
  if (authHeader?.startsWith('Bearer ') && env.ADMIN_TOKEN) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (safeEqual(token, env.ADMIN_TOKEN)) {
      return {
        id: 'api-token',
        email: 'api-token@local',
        name: 'API Token',
        provider: 'token',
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
    return reply.code(401).send({ error: 'Authentication required' });
  }
  request.adminUser = user;
}

function setSessionCookie(reply: FastifyReply, user: AdminUser): void {
  const env = getEnv();
  const token = createSessionToken(user);
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

function setOAuthStateCookie(reply: FastifyReply, payload: OAuthStatePayload): void {
  const env = getEnv();
  const token = encryptSecret(JSON.stringify(payload), getSessionKey());
  reply.setCookie(OAUTH_STATE_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    maxAge: 600,
  });
}

function readOAuthStateCookie(request: FastifyRequest): OAuthStatePayload | null {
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

  app.get('/admin/api/auth/providers', async () => {
    const env = getEnv();
    return {
      oidc: hasOidcConfig(env),
      github: hasGithubOAuthConfig(env),
      tokenEnabled: Boolean(env.ADMIN_TOKEN),
    };
  });

  app.get('/admin/api/auth/me', async (request, reply) => {
    const user = extractAuthenticatedUser(request);
    if (!user) {
      return reply.code(401).send({ authenticated: false });
    }
    return { authenticated: true, user };
  });

  app.post('/admin/api/auth/logout', async (_request, reply) => {
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    reply.clearCookie(OAUTH_STATE_COOKIE_NAME, { path: '/' });
    return { ok: true };
  });

  // OIDC login
  app.get('/admin/api/auth/login/oidc', async (_request, reply) => {
    const env = getEnv();
    if (!hasOidcConfig(env)) {
      return reply.code(404).send({ error: 'OIDC is not configured' });
    }
    const config = await getOidcConfig();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);

    setOAuthStateCookie(reply, {
      provider: 'oidc',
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
      code_challenge_method: 'S256',
    });

    return reply.redirect(authUrl.href);
  });

  app.get('/admin/api/auth/callback/oidc', async (request, reply) => {
    const env = getEnv();
    if (!hasOidcConfig(env)) {
      return reply.code(404).send({ error: 'OIDC is not configured' });
    }
    const saved = readOAuthStateCookie(request);
    reply.clearCookie(OAUTH_STATE_COOKIE_NAME, { path: '/' });
    if (!saved || saved.provider !== 'oidc' || !saved.codeVerifier) {
      return reply.code(400).send({ error: 'Invalid or expired OIDC state' });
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
      const email = String(claims?.email ?? '');
      const name = String(claims?.name ?? claims?.preferred_username ?? email ?? 'Admin');
      const sub = String(claims?.sub ?? email);

      if (!isEmailAllowed(email, env.ALLOWED_ADMIN_EMAILS, env.NODE_ENV === 'production')) {
        logger.warn({ email }, 'OIDC login rejected by allowlist');
        return reply.redirect(`${env.APP_BASE_URL}/admin/login?error=unauthorized`);
      }

      setSessionCookie(reply, {
        id: sub,
        email,
        name,
        provider: 'oidc',
      });
      return reply.redirect(`${env.APP_BASE_URL}/admin/reviews`);
    } catch (err) {
      logger.error({ err }, 'OIDC callback failed');
      return reply.redirect(`${env.APP_BASE_URL}/admin/login?error=oidc_failed`);
    }
  });

  // GitHub OAuth login
  app.get('/admin/api/auth/login/github', async (_request, reply) => {
    const env = getEnv();
    if (!hasGithubOAuthConfig(env)) {
      return reply.code(404).send({ error: 'GitHub OAuth is not configured' });
    }
    const state = crypto.randomBytes(24).toString('base64url');
    setOAuthStateCookie(reply, {
      provider: 'github',
      state,
      exp: Date.now() + 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: env.GITHUB_OAUTH_CLIENT_ID,
      redirect_uri: env.GITHUB_OAUTH_REDIRECT_URI,
      scope: 'read:user user:email read:org',
      state,
    });
    return reply.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`);
  });

  app.get('/admin/api/auth/callback/github', async (request, reply) => {
    const env = getEnv();
    if (!hasGithubOAuthConfig(env)) {
      return reply.code(404).send({ error: 'GitHub OAuth is not configured' });
    }
    const query = request.query as { code?: string; state?: string };
    const saved = readOAuthStateCookie(request);
    reply.clearCookie(OAUTH_STATE_COOKIE_NAME, { path: '/' });

    if (!saved || saved.provider !== 'github' || !query.code || !query.state || !safeEqual(query.state, saved.state)) {
      return reply.redirect(`${env.APP_BASE_URL}/admin/login?error=invalid_state`);
    }

    try {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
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
        accept: 'application/vnd.github+json',
        'user-agent': 'pr-review-bot',
      };

      const [userRes, emailsRes, orgsRes] = await Promise.all([
        fetch('https://api.github.com/user', { headers: ghHeaders }),
        fetch('https://api.github.com/user/emails', { headers: ghHeaders }),
        fetch('https://api.github.com/user/orgs', { headers: ghHeaders }),
      ]);

      const ghUser = (await userRes.json()) as { id: number; login: string; name?: string; email?: string; avatar_url?: string };
      const ghEmails = (await emailsRes.json().catch(() => [])) as { email: string; primary?: boolean; verified?: boolean }[];
      const ghOrgs = (await orgsRes.json().catch(() => [])) as { login: string }[];

      const primaryEmail =
        (Array.isArray(ghEmails) && ghEmails.find((e) => e.primary && e.verified)?.email) ||
        ghUser.email ||
        '';
      const orgLogins = Array.isArray(ghOrgs) ? ghOrgs.map((o) => o.login) : [];

      const allowed = isGithubUserAllowed({
        login: ghUser.login,
        email: primaryEmail,
        orgs: orgLogins,
        allowedLogins: env.ALLOWED_GITHUB_LOGINS,
        allowedOrgs: env.ALLOWED_GITHUB_ORGS,
        allowedEmails: env.ALLOWED_ADMIN_EMAILS,
        isProduction: env.NODE_ENV === 'production',
      });

      if (!allowed) {
        logger.warn({ login: ghUser.login, primaryEmail, orgLogins }, 'GitHub OAuth login rejected by allowlist');
        return reply.redirect(`${env.APP_BASE_URL}/admin/login?error=unauthorized`);
      }

      setSessionCookie(reply, {
        id: String(ghUser.id),
        email: primaryEmail || `${ghUser.login}@users.noreply.github.com`,
        name: ghUser.name || ghUser.login,
        provider: 'github',
        avatarUrl: ghUser.avatar_url,
      });
      return reply.redirect(`${env.APP_BASE_URL}/admin/reviews`);
    } catch (err) {
      logger.error({ err }, 'GitHub OAuth callback failed');
      return reply.redirect(`${env.APP_BASE_URL}/admin/login?error=github_failed`);
    }
  });
}
