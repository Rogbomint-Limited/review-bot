import "dotenv/config";
import { z } from "zod";

const csvList = z
	.string()
	.optional()
	.default("")
	.transform((val) =>
		val
			.split(",")
			.map((s) => s.trim())
			.filter(Boolean),
	);

const envSchema = z.object({
	PORT: z.coerce.number().int().positive().default(3000),
	HOST: z.string().default("0.0.0.0"),
	NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
	LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
	APP_NAME: z
		.string()
		.optional()
		.transform((val) => val?.trim() || "PR Review Bot"),
	APP_BASE_URL: z.string().url().default("http://localhost:3000"),

	DATABASE_URL: z.string().min(1).default("postgres://bot:bot@localhost:5432/pr_review_bot"),
	REDIS_URL: z.string().min(1).default("redis://localhost:6379"),

	ENCRYPTION_KEY: z.string().optional().default(""),
	SESSION_SECRET: z.string().optional().default(""),
	ADMIN_TOKEN: z.string().optional().default(""),

	// OIDC
	OIDC_ISSUER_URL: z.string().optional().default(""),
	OIDC_CLIENT_ID: z.string().optional().default(""),
	OIDC_CLIENT_SECRET: z.string().optional().default(""),
	OIDC_REDIRECT_URI: z
		.string()
		.optional()
		.default("http://localhost:3000/admin/api/auth/callback/oidc"),
	OIDC_SCOPES: z.string().default("openid email profile"),

	// GitHub OAuth
	GITHUB_OAUTH_CLIENT_ID: z.string().optional().default(""),
	GITHUB_OAUTH_CLIENT_SECRET: z.string().optional().default(""),
	GITHUB_OAUTH_REDIRECT_URI: z
		.string()
		.optional()
		.default("http://localhost:3000/admin/api/auth/callback/github"),

	// Allowlists
	ALLOWED_ADMIN_EMAILS: csvList,
	ALLOWED_GITHUB_LOGINS: csvList,
	ALLOWED_GITHUB_ORGS: csvList,

	// GitHub App
	GITHUB_APP_ID: z.string().optional().default(""),
	GITHUB_PRIVATE_KEY_BASE64: z.string().optional().default(""),
	GITHUB_WEBHOOK_SECRET: z.string().optional().default(""),
	BOT_HANDLE: z.string().default("my-pr-review-bot"),

	// LLM Router
	LLM_FAST_PROVIDER: z.enum(["openai", "anthropic"]).default("openai"),
	LLM_FAST_BASE_URL: z.string().default("https://api.openai.com/v1"),
	LLM_FAST_API_KEY: z.string().optional().default(""),
	LLM_FAST_MODEL: z.string().default("gpt-4o-mini"),
	LLM_FAST_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(1200),
	LLM_FAST_REASONING_EFFORT: z
		.enum(["", "none", "minimal", "low", "medium", "high"])
		.optional()
		.default(""),

	LLM_DEEP_PROVIDER: z.enum(["openai", "anthropic"]).default("openai"),
	LLM_DEEP_BASE_URL: z.string().default("https://api.openai.com/v1"),
	LLM_DEEP_API_KEY: z.string().optional().default(""),
	LLM_DEEP_MODEL: z.string().default("gpt-4o"),
	LLM_DEEP_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(1800),
	LLM_DEEP_REASONING_EFFORT: z
		.enum(["", "none", "minimal", "low", "medium", "high"])
		.optional()
		.default(""),

	EMBEDDING_BASE_URL: z.string().default("https://api.openai.com/v1"),
	EMBEDDING_API_KEY: z.string().optional().default(""),
	EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
	EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(1536),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

export function getEnv(overrides?: NodeJS.ProcessEnv): Env {
	if (overrides) {
		return envSchema.parse(overrides);
	}
	if (!cachedEnv) {
		cachedEnv = envSchema.parse(process.env);
	}
	return cachedEnv;
}

export function resetEnvCache(): void {
	cachedEnv = null;
}

export function hasOidcConfig(env: Env = getEnv()): boolean {
	return Boolean(env.OIDC_ISSUER_URL && env.OIDC_CLIENT_ID && env.OIDC_CLIENT_SECRET);
}

export function hasGithubOAuthConfig(env: Env = getEnv()): boolean {
	return Boolean(env.GITHUB_OAUTH_CLIENT_ID && env.GITHUB_OAUTH_CLIENT_SECRET);
}
