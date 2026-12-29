export {
	kbCategoryEnum,
	kbChunks,
	kbDocumentRepos,
	kbDocuments,
	kbScopeEnum,
	kbStatusEnum,
} from "./schema.js";
export type { KbChunkRow, KbDocumentRepoRow, KbDocumentRow } from "./schema.js";
export type {
	KbCategory,
	KbScope,
	KbStatus,
	ParsedSection,
	RetrievedKbChunk,
	TextChunk,
} from "./types/kb.types.js";
export { toKbDocumentDto, type KbDocumentDto } from "./dtos/kb.dto.js";
export {
	createKbJsonSchema,
	patchKbSchema,
	type CreateKbInput,
	type PatchKbInput,
} from "./validators/kb.validator.js";
export { parseDocumentBuffer, splitByMarkdownHeadings } from "./services/kb-parser.js";
export { chunkSections } from "./services/kb-chunker.js";
export { generateEmbeddings } from "./services/kb-embedder.js";
export { ingestKbDocument } from "./services/kb-ingestion.service.js";
export { normalizeRepoIds, retrieveActiveKbChunks } from "./services/kb-retrieval.service.js";
export { createKbDocument, listKbDocuments, updateKbDocument } from "./services/kb.service.js";
export { registerKbRoutes } from "./routes/kb.routes.js";
