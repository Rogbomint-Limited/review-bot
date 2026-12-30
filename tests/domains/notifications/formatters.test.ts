import { describe, expect, it } from "vitest";
import {
	escapeHtml,
	formatGoogleChatPayload,
	formatSlackPayload,
	formatTelegramMessage,
} from "../../../src/domains/notifications/index.js";

describe("notification formatters", () => {
	const sampleEvent = {
		event: "blocker.detected" as const,
		repo: "org/service-a",
		pr_number: 128,
		pr_url: "https://github.com/org/service-a/pull/128",
		branch: "dev",
		decision: "changes_requested",
		linked_issue: "#412",
		blocker_count: 2,
		summary: "Missing <balance> check & enforcement.",
		timestamp: "2026-12-19T16:30:00Z",
	};

	it("formats Slack Block Kit, escaped Telegram HTML, and Google Chat Cards v2", () => {
		const slack = formatSlackPayload(sampleEvent);
		expect(Array.isArray(slack.blocks)).toBe(true);

		const tg = formatTelegramMessage(sampleEvent);
		expect(tg).toContain("&lt;balance&gt;");
		expect(tg).toContain("&amp;");
		expect(escapeHtml("<script>")).toBe("&lt;script&gt;");

		const gchat = formatGoogleChatPayload(sampleEvent);
		expect(Array.isArray(gchat.cardsV2)).toBe(true);
	});
});
