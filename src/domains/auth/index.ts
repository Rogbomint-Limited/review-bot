export type { AdminUser, OAuthStatePayload, SessionPayload } from "./types/auth.types.js";
export type { AuthMeDto, AuthProvidersDto } from "./dtos/auth.dto.js";
export {
	githubCallbackQuerySchema,
	type GithubCallbackQuery,
} from "./validators/auth.validator.js";
export {
	createSessionToken,
	extractAuthenticatedUser,
	isEmailAllowed,
	isGithubUserAllowed,
	requireAdminAuth,
	SESSION_COOKIE_NAME,
	verifySessionToken,
} from "./services/auth.service.js";
export { registerAuthRoutes } from "./routes/auth.routes.js";
