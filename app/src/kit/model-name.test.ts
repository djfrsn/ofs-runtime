import { expect, test } from "vitest";
import { modelName, modelWords } from "./model-name.ts";

test.each([
  ["claude-sonnet-5-6", "Sonnet 5.6"],
  ["claude-opus-5", "Opus 5"],
  ["claude-haiku-4-5-20251001", "Haiku 4.5"],
  ["anthropic/claude-sonnet-5-6", "Sonnet 5.6"],
  ["gpt-5.6-luna", "GPT-5.6 Luna"],
  ["openai/gpt-5", "GPT-5"],
  ["kimi-k3", "Kimi K3"],
  ["moonshotai/kimi-k3", "Kimi K3"],
  ["gemini-helium", "Gemini Helium"],
  ["gemini-4-carbon", "Gemini Carbon"],
  ["gemini-4-neon", "Gemini Neon"],
  ["google/gemini-4-hydrogen", "Gemini Hydrogen"],
])("%s is called %s", (id, name) => {
  expect(modelName(id)).toBe(name);
});

test.each([
  "house-large-2",
  "opus",
  "gpt-terra",
  "claude-made-up",
  "claude-made-up-5",
  "claude-madeup-5",
  "gpt-5-made-up",
  "gpt-5-madeup",
  "gemini-made-up",
  "gemini-4",
  "",
])("an id it does not know stays as it is: “%s”", (id) => {
  expect(modelName(id)).toBe(id);
});

test("in a line of words each model is called by its name, and the rest stays", () => {
  expect(
    modelWords("all: antigravity gemini-helium, claude-opus-5-6 (3)"),
  ).toBe("all: antigravity Gemini Helium, Opus 5.6 (3)");
  expect(modelWords("house-large-2 · high")).toBe("house-large-2 · high");
});
