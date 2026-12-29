import type { KbDocumentRow } from "../schema.js";

export type KbDocumentDto = Omit<KbDocumentRow, "rawContent"> & {
	repoIds: string[];
	preview?: string;
	chunkCount?: number;
};

export function toKbDocumentDto(
	row: KbDocumentRow,
	repoIds: string[],
	extras?: { includePreview?: boolean; chunkCount?: number },
): KbDocumentDto {
	const { rawContent, ...rest } = row;
	return {
		...rest,
		repoIds,
		...(extras?.includePreview ? { preview: rawContent.slice(0, 240) } : {}),
		...(extras?.chunkCount !== undefined ? { chunkCount: extras.chunkCount } : {}),
	};
}
