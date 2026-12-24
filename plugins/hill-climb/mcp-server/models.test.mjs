import assert from "node:assert/strict";
import { test } from "node:test";

import { modelLabel } from "./models.mjs";

test("modelLabel matches the model picker names", () => {
	assert.equal(modelLabel("claude-opus-5.5"), "Claude Opus 5.5");
	assert.equal(modelLabel("gpt-6.2-sol"), "GPT-6.2 Sol");
	assert.equal(modelLabel("gpt-5.6-sol-fast"), "GPT-5.6 Sol Fast");
	assert.equal(modelLabel("gpt-5.3-codex"), "GPT-5.3-Codex");
	assert.equal(modelLabel("gemini-4-neon"), "Gemini 4 Neon");
	assert.equal(modelLabel("grok-4.7"), "Grok 4.7");
	assert.equal(modelLabel("mai-code-2"), "MAI Code 2");
	assert.equal(modelLabel("o3-mini"), "o3-mini");
});
