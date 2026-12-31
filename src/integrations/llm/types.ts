export type ModelProfile = "fast" | "deep";

export interface LlmRequest {
	profile: ModelProfile;
	systemPrompt: string;
	userPrompt: string;
	maxTokens?: number;
	temperature?: number;
}

export interface LlmResponse {
	text: string;
	model: string;
	inputTokens: number;
	outputTokens: number;
	reasoningTokens?: number;
	finishReason?: string;
}

export interface LlmPort {
	completeJson(req: LlmRequest): Promise<LlmResponse>;
}
