import type { AdminUser } from "../types/auth.types.js";

export interface AuthProvidersDto {
	oidc: boolean;
	github: boolean;
	tokenEnabled: boolean;
	appName: string;
}

export interface AuthMeDto {
	authenticated: boolean;
	user?: AdminUser;
}
