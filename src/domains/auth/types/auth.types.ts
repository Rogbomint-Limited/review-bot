export interface AdminUser {
	id: string;
	email: string;
	name: string;
	provider: "oidc" | "github" | "token";
	avatarUrl?: string;
}

export interface SessionPayload {
	user: AdminUser;
	exp: number;
}

export interface OAuthStatePayload {
	provider: "oidc" | "github";
	state: string;
	nonce?: string;
	codeVerifier?: string;
	exp: number;
}
