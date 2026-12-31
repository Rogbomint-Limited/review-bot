import { getEnv } from "../../config/env.js";
import { logger } from "../../lib/logger.js";
import type { LlmPort, LlmRequest, LlmResponse } from "./types.js";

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
		const reasoningEffort =
			req.profile === "deep" ? env.LLM_DEEP_REASONING_EFFORT : env.LLM_FAST_REASONING_EFFORT;
		if (reasoningEffort) {
			openaiBody.reasoning_effort = reasoningEffort;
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
			choices: { message?: { content?: string | null }; finish_reason?: string }[];
			model: string;
			usage?: {
				prompt_tokens?: number;
				completion_tokens?: number;
				completion_tokens_details?: { reasoning_tokens?: number };
			};
		};

		const rawContent = data.choices[0]?.message?.content;
		const finishReason = data.choices[0]?.finish_reason;
		const outputTokens = data.usage?.completion_tokens ?? 0;
		const reasoningTokens = data.usage?.completion_tokens_details?.reasoning_tokens;
		const contentEmpty = typeof rawContent !== "string" || rawContent.trim().length === 0;

		if (contentEmpty && (finishReason === "length" || finishReason === "max_tokens")) {
			logger.warn(
				{
					model: data.model ?? model,
					profile: req.profile,
					finishReason,
					outputTokens,
					...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
					contentEmpty: true,
				},
				"LLM returned empty content after hitting output token limit",
			);
		}

		return {
			text: rawContent ?? "{}",
			model: data.model ?? model,
			inputTokens: data.usage?.prompt_tokens ?? 0,
			outputTokens,
			...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
			finishReason,
		};
	}
}
