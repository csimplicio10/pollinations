import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { textTools } from "../src/services/textService.js";

const shape = textTools.find(([name]) => name === "generateText")[2];
const schema = z.object(shape);
const messages = [{ role: "user", content: "Hello" }];

for (const [name, params] of [
    ["tool parameters", {
        tools: [{ type: "function", function: {
            name: "lookup",
            parameters: { type: "object", properties: { city: { type: "string" } } },
        } }],
    }],
    ["legacy function parameters", {
        functions: [{ name: "lookup", parameters: { type: "object" } }],
    }],
    ["structured output schema", {
        response_format: { type: "json_schema", json_schema: {
            name: "answer", schema: { type: "object", properties: { answer: { type: "string" } } },
        } },
    }],
    ["token bias", { logit_bias: { "42": -10, "43": 5 } }],
]) {
    test(`generateText accepts ${name}`, () => {
        const result = schema.parse({ messages, ...params });
        assert.deepEqual(result, { messages, ...params });
    });
}

test("generateText rejects nonnumeric token bias", () => {
    assert.equal(schema.safeParse({ messages, logit_bias: { "42": "wrong" } }).success, false);
});
