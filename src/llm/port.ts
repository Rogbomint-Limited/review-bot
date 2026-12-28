import { getEnv } from "../config/env.js";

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
	finishReason?: string;
}

export interface LlmPort {
	completeJson(req: LlmRequest): Promise<LlmResponse>;
}

export function extractJsonObject(raw: string): string {
	const trimmed = raw.trim();
	const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
	if (fenced) {
		return fenced[1].trim();
	}
	const firstBrace = trimmed.indexOf("{");
	const lastBrace = trimmed.lastIndexOf("}");
	if (firstBrace !== -1 && lastBrace > firstBrace) {
		return trimmed.slice(firstBrace, lastBrace + 1);
	}
	return trimmed;
}

export class TieredLlmAdapter implements LlmPort {
	private readonly fetchImpl: typeof fetch;

	constructor(fetchImpl: typeof fetch = fetch) {
		this.fetchImpl = fetchImpl;
	}

	async completeJson(req: LlmRequest): Promise<LlmResponse> {
		const env = getEnv();
		const provider = req.profile === "deep" ? env.LLM_DEEP_PROVIDER : env.LLM_FAST_PROVIDER;
		const baseUrl = (
			req.profile === "deep" ? env.LLM_DEEP_BASE_URL : env.LLM_FAST_BASE_URL
		).replace(/\/+$/, "");
		const apiKey = req.profile === "deep" ? env.LLM_DEEP_API_KEY : env.LLM_FAST_API_KEY;
		const model = req.profile === "deep" ? env.LLM_DEEP_MODEL : env.LLM_FAST_MODEL;
		const defaultMaxTokens =
			req.profile === "deep" ? env.LLM_DEEP_MAX_OUTPUT_TOKENS : env.LLM_FAST_MAX_OUTPUT_TOKENS;
		const maxTokens = req.maxTokens ?? defaultMaxTokens;

		if (!apiKey) {
			throw new Error(`Missing API key for LLM profile "${req.profile}"`);
		}

		if (provider === "anthropic") {
			const response = await this.fetchImpl(`${baseUrl}/messages`, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					"x-api-key": apiKey,
					"anthropic-version": "2023-06-01",
				},
				body: JSON.stringify({
					model,
					max_tokens: maxTokens,
					temperature: req.temperature ?? 0.1,
					system: [
						{
							type: "text",
							text: req.systemPrompt,
							cache_control: { type: "ephemeral" },
						},
					],
					messages: [{ role: "user", content: req.userPrompt }],
				}),
			});

			if (!response.ok) {
				const errText = await response.text().catch(() => "");
				throw new Error(`Anthropic API error (${response.status}): ${errText.slice(0, 300)}`);
			}

			const data = (await response.json()) as {
				content: { type: string; text?: string }[];
				model: string;
				stop_reason?: string;
				usage?: { input_tokens?: number; output_tokens?: number };
			};
			const text = data.content
				.filter((c) => c.type === "text" && c.text)
				.map((c) => c.text)
				.join("\n");

			return {
				text,
				model: data.model ?? model,
				inputTokens: data.usage?.input_tokens ?? 0,
				outputTokens: data.usage?.output_tokens ?? 0,
				finishReason: data.stop_reason,
			};
		}

		// OpenAI-compatible chat completions
		const openaiBody: Record<string, unknown> = {
			model,
			temperature: req.temperature ?? 0.1,
			max_tokens: maxTokens,
			response_format: { type: "json_object" },
			messages: [
				{ role: "system", content: req.systemPrompt },
				{ role: "user", content: req.userPrompt },
			],
		};
		if (req.profile === "deep" && env.LLM_DEEP_REASONING_EFFORT) {
			openaiBody.reasoning_effort = env.LLM_DEEP_REASONING_EFFORT;
		}

		const response = await this.fetchImpl(`${baseUrl}/chat/completions`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				authorization: `Bearer ${apiKey}`,
			},
			body: JSON.stringify(openaiBody),
		});

		if (!response.ok) {
			const errText = await response.text().catch(() => "");
			throw new Error(`OpenAI-compatible API error (${response.status}): ${errText.slice(0, 300)}`);
		}

		const data = (await response.json()) as {
			choices: { message?: { content?: string }; finish_reason?: string }[];
			model: string;
			usage?: { prompt_tokens?: number; completion_tokens?: number };
		};

		return {
			text: data.choices[0]?.message?.content ?? "{}",
			model: data.model ?? model,
			inputTokens: data.usage?.prompt_tokens ?? 0,
			outputTokens: data.usage?.completion_tokens ?? 0,
			finishReason: data.choices[0]?.finish_reason,
		};
	}
}
