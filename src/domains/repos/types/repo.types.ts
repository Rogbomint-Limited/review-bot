export type { RepoDependencyRow, RepoRow } from "../schema.js";

export interface RepoDependencyWithTarget {
	id: string;
	sourceRepoId: string;
	targetRepoId: string;
	targetFullName: string;
	relationship: string;
	contractHint: string;
	createdAt: Date;
}
