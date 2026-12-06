import { describe, expect, it } from "vitest";
import {
    requireChatCompletionUsage,
    requireChatStreamUsage,
} from "../../src/text/chat/usage.js";
import { genericOpenAIClient } from "../../src/text/genericOpenAIClient.js";
import { isRetryableFallbackError } from "../../src/fallback.ts";

const usage = { prompt_tokens: 8, completion_tokens: 3, total_tokens: 11 };
const messages = [{ role: "user" as const, content: "Synthetic fixture" }];
const model = "moonshotai/kimi-k2.6";
const event = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
const done = "data: [DONE]\n\n";
const reasoning = event({
    choices: [{ delta: { reasoning_content: "fixture" }, index: 0 }],
});

function mockCompletion(body: Response, stream: boolean) {
    return genericOpenAIClient(messages, { model, stream }, {
        endpoint: "https://provider.test/chat",
        fetcher: async () => body,
    });
}

describe("Issue 21437 synthetic provider responses", () => {
    it.each(["stop", "length", "content_filter"])(
        "validates reported usage on JSON finish_reason=%s",
        async (finish_reason) => {
            const completion = await mockCompletion(Response.json({
                choices: [{ index: 0, message: { role: "assistant", content: "fixture" }, finish_reason }],
                usage,
            }), false);
            expect(() => requireChatCompletionUsage(completion)).not.toThrow();
            expect(completion.usage).toEqual(usage);
        },
    );

    it.each([undefined, null, { prompt_tokens: 8 }, { ...usage, completion_tokens: -1 }])(
        "rejects missing or invalid JSON usage: %j",
        async (reportedUsage) => {
            const completion = await mockCompletion(Response.json({
                choices: [{ index: 0, message: { role: "assistant", content: "fixture" }, finish_reason: "stop" }],
                usage: reportedUsage,
            }), false);
            const error = (() => {
                try {
                    requireChatCompletionUsage(completion);
                } catch (caught) {
                    return caught;
                }
            })();
            expect(error).toMatchObject({ status: 502 });
            expect(isRetryableFallbackError(error)).toBe(true);
        },
    );

    it.each([done, ""])(
        "rejects reasoning-only SSE without usage, terminal marker=%j",
        async (terminal) => {
            const completion = await mockCompletion(new Response(
                reasoning + terminal, { headers: { "content-type": "text/event-stream" } },
            ), true);
            if (!completion.responseStream) throw new Error("Missing stream");
            const output = await new Response(requireChatStreamUsage(
                completion.responseStream,
            )).text();
            expect(output).toContain('"code":"usage_missing"');
            expect(output).not.toContain("[DONE]");
        },
    );

    it("preserves valid SSE usage with reasoning and output", async () => {
        const wire = reasoning + event({
            choices: [{ index: 0, delta: { content: "fixture" }, finish_reason: "stop" }],
        }) + event({ choices: [], usage }) + done;
        const completion = await mockCompletion(new Response(wire, {
            headers: { "content-type": "text/event-stream" },
        }), true);
        if (!completion.responseStream) throw new Error("Missing stream");
        expect(await new Response(requireChatStreamUsage(completion.responseStream)).text()).toBe(wire);
    });

    it("preserves a late explicit SSE error instead of replacing it with usage_missing", async () => {
        const wire = reasoning + event({ error: { code: 503, message: "fixture upstream failure" } }) + done;
        const completion = await mockCompletion(new Response(wire, {
            headers: { "content-type": "text/event-stream" },
        }), true);
        if (!completion.responseStream) throw new Error("Missing stream");
        expect(await new Response(requireChatStreamUsage(completion.responseStream)).text()).toBe(wire);
    });
});
