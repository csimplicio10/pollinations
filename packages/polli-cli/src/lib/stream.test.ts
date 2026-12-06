import { expect, it } from "vitest";
import { streamSSE } from "./stream.js";

it("reads data lines without a space after the colon", async () => {
    const response = new Response(
        'data:{"choices":[{"delta":{"content":"Hello"}}]}\n\ndata:[DONE]\n\n',
    );
    const chunks: string[] = [];
    for await (const chunk of streamSSE(response)) chunks.push(chunk);
    expect(chunks).toEqual(["Hello"]);
});

it("rejects a stream that ends before [DONE]", async () => {
    const response = new Response(
        'data: {"choices":[{"delta":{"content":"An unfinished answer"}}]}\n\n',
    );
    const stream = streamSSE(response);
    expect(await stream.next()).toEqual({
        value: "An unfinished answer",
        done: false,
    });
    // Only [DONE] terminates an OpenAI-compatible stream successfully.
    await expect(stream.next()).rejects.toThrow(
        "Stream interrupted before [DONE]",
    );
});

it("yields refusal deltas as text", async () => {
    const response = new Response(
        'data: {"choices":[{"delta":{"refusal":"I cannot help with that."}}]}\n\ndata: [DONE]\n\n',
    );
    const chunks: string[] = [];
    for await (const chunk of streamSSE(response)) chunks.push(chunk);
    expect(chunks).toEqual(["I cannot help with that."]);
});

it.each(["\n", "\r\n", "\r"])(
    "reassembles multiline SSE data and UTF-8 across byte boundaries (%j)",
    async (newline) => {
        const frames = [
            ": keepalive",
            "",
            "event: message",
            'data: {"choices":[',
            'data: {"delta":{"content":"café 🌸"}}]}',
            "",
            'data: {"choices":[],"usage":{"total_tokens":7}}',
            "",
            "data: [DONE]",
            "",
            "",
        ].join(newline);
        const bytes = new TextEncoder().encode(frames);
        const response = new Response(
            new ReadableStream<Uint8Array>({
                start(controller) {
                    for (const byte of bytes)
                        controller.enqueue(Uint8Array.of(byte));
                    controller.close();
                },
            }),
        );
        const chunks: string[] = [];
        for await (const chunk of streamSSE(response)) chunks.push(chunk);
        expect(chunks).toEqual(["café 🌸"]);
    },
);

it("does not silently discard an invalid JSON event before DONE", async () => {
    const response = new Response(
        'data: {"choices":[{"delta":{"content":"partial"}}]}\n\ndata: {invalid-json}\n\ndata: [DONE]\n\n',
    );
    const stream = streamSSE(response);
    expect(await stream.next()).toEqual({ value: "partial", done: false });
    await expect(stream.next()).rejects.toThrow("Invalid JSON in SSE event");
});

it.each(["null", "42", "[]"])(
    "rejects a non-object JSON event (%s)",
    async (payload) => {
        const response = new Response(
            `data: ${payload}\n\ndata: [DONE]\n\n`,
        );
        await expect(streamSSE(response).next()).rejects.toThrow(
            "Invalid SSE event payload",
        );
    },
);
