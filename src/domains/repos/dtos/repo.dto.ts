import type { RepoRow } from "../schema.js";

export type RepoDto = Omit<RepoRow, "credentialsEnc"> & {
	hasCredentials: boolean;
};

export function toRepoDto(row: RepoRow): RepoDto {
	const { credentialsEnc, ...rest } = row;
	return {
		...rest,
		hasCredentials: Boolean(credentialsEnc),
	};
}
