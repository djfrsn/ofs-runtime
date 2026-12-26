// @module-tag ordinary
/** The server's rule for a model's everyday name is the page's: neither can import the other's. */
import { expect, it } from "vitest";
import { modelName as onThePage } from "../../app/src/kit/model-name.ts";
import { modelName } from "../../src/model/model-name.js";

it.each([
  ["claude-sonnet-5-6", "Sonnet 5.6"],
  ["claude-opus-5", "Opus 5"],
  ["claude-haiku-4-5-20251001", "Haiku 4.5"],
  ["anthropic/claude-sonnet-5-6", "Sonnet 5.6"],
  ["gpt-5.6-luna", "GPT-5.6 Luna"],
  ["openai/gpt-5", "GPT-5"],
  ["moonshotai/kimi-k3", "Kimi K3"],
  ["opus", "opus"],
  ["gpt-5-madeup", "gpt-5-madeup"],
  ["", ""],
])("%s is called %s, by the server and by the page", (id, name) => {
  expect(modelName(id)).toBe(name);
  expect(onThePage(id)).toBe(name);
});
