import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { imageTools } from "../src/services/imageService.js";

const shape = imageTools.find(([name]) => name === "generateImage")[2];

test("generateImage accepts the API's auto quality value", () => {
    const parsed = z.object(shape).parse({
        prompt: "a bee",
        quality: "auto",
    });
    assert.equal(parsed.quality, "auto");
});

test("generateImage still accepts standard and hd", () => {
    for (const quality of ["standard", "hd"]) {
        const parsed = z.object(shape).parse({ prompt: "a bee", quality });
        assert.equal(parsed.quality, quality);
    }
});

const videoShape = imageTools.find(([name]) => name === "generateVideo")[2];
const videoSchema = z.object(videoShape);

test("generateVideo rejects durations outside Gen's integer range", () => {
    for (const duration of [-1, 0, 0.5, 1.5, 120.5, 121, 1000]) {
        assert.equal(
            videoSchema.safeParse({ prompt: "a bee", duration }).success,
            false,
        );
    }
});

test("generateVideo accepts omitted duration and integer boundary values", () => {
    assert.equal(videoSchema.safeParse({ prompt: "a bee" }).success, true);
    for (const duration of [1, 4, 5, 8, 15, 30, 120]) {
        assert.equal(
            videoSchema.parse({ prompt: "a bee", duration }).duration,
            duration,
        );
    }
});
