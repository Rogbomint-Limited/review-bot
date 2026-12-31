import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "../../../src/config/env.js";
import { TieredLlmAdapter } from "../../../src/integrations/llm/tiered-llm.adapter.js";

describe("TieredLlmAdapter", () => {
	const originalEnv = { ...process.env };

	beforeEach(() => {
		process.env = {
			...originalEnv,
			LLM_FAST_PROVIDER: "openai",
			LLM_FAST_BASE_URL: "https://openrouter.ai/api/v1",
			LLM_FAST_API_KEY: "test-fast-key",
			LLM_FAST_MODEL: "anthropic/claude-haiku-5.5",
			LLM_FAST_MAX_OUTPUT_TOKENS: "1200",
			LLM_FAST_REASONING_EFFORT: "none",
		};
		resetEnvCache();
	});

	afterEach(() => {
		process.env = { ...originalEnv };
		resetEnvCache();
	});

	it("sends reasoning_effort for fast profile and captures reasoningTokens", async () => {
		let capturedBody: Record<string, unknown> | undefined;
		const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
			capturedBody = JSON.parse(String(init?.body));
			return new Response(
				JSON.stringify({
					model: "anthropic/claude-haiku-5.5",
					choices: [
						{
							message: { content: null },
							finish_reason: "length",
						},
					],
					usage: {
						prompt_tokens: 500,
						completion_tokens: 800,
						completion_tokens_details: { reasoning_tokens: 790 },
					},
				}),
				{ status: 200, headers: { "content-type": "application/json" } },
			);
		}) as unknown as typeof fetch;

		const adapter = new TieredLlmAdapter(mockFetch);
		const res = await adapter.completeJson({
			profile: "fast",
			systemPrompt: "sys",
			userPrompt: "user",
		});

		expect(capturedBody?.reasoning_effort).toBe("none");
		expect(capturedBody?.max_tokens).toBe(1200);
		expect(res.text).toBe("{}");
		expect(res.finishReason).toBe("length");
		expect(res.outputTokens).toBe(800);
		expect(res.reasoningTokens).toBe(790);
	});
});
