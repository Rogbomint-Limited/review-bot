export type { KbChunkRow, KbDocumentRepoRow, KbDocumentRow } from "../schema.js";

export type KbScope = "org" | "repo" | "service";
export type KbCategory =
	"prd" | "policy" | "architecture" | "convention" | "pricing" | "admin_note";
export type KbStatus = "draft" | "active" | "retired";

export interface ParsedSection {
	headingOrPage: string;
	content: string;
}

export interface TextChunk {
	chunkIndex: number;
	headingOrPage: string;
	content: string;
}

export interface RetrievedKbChunk {
	chunkId: string;
	docId: string;
	title: string;
	category: string;
	scope: KbScope;
	headingOrPage: string;
	content: string;
	score: number;
}
