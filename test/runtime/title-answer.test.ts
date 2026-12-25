/**
 * What the model that writes a title is told and which answers are taken
 * (`src/runtime/title-prompt.ts`), and which model of which adapter is asked
 * (`src/runtime/title-model.ts`).
 */
import { describe, expect, it } from "vitest";
import { resultBlock } from "../../src/exec/protocol.js";
import { titleAgent } from "../../src/runtime/title-model.js";
import { readTitle, titlePrompt } from "../../src/runtime/title-prompt.js";
import { TITLE_REQUESTS } from "../real/title-requests.js";

describe("the message to the model", () => {
  it.each(TITLE_REQUESTS)(
    "holds the request as data: $about",
    ({ request }) => {
      const mark = "request-abc";
      expect(titlePrompt(request, mark)).toContain(
        `--- ${mark} ---\n${request}\n--- ${mark} ---`,
      );
    },
  );

  it("holds the start of a long request, and says that it is cut", () => {
    const prompt = titlePrompt(`${"é".repeat(6000)}END`, "m");
    expect(prompt).toContain("é\n[cut here]\n--- m ---");
    expect(prompt).not.toContain("END");
  });
});

const answered = (title: string) => readTitle(resultBlock({ title }));

describe("the answer", () => {
  it("is the block's title, whatever is said before it", () => {
    const text = `Here is a title.\n\n${resultBlock({ title: " Fix login. " })}`;
    expect(readTitle(text)).toEqual({ ok: true, value: "Fix login" });
    expect(answered("é".repeat(70)).ok).toBe(true);
  });

  it.each([
    "",
    "...",
    "Fix\nlogin",
    "x".repeat(71),
    "# Fix login",
    "- Fix login",
    "Fix **login**",
    "Fix `login`",
    "See [login](x)",
    "<the title>",
  ])("is refused when it breaks a title's rule: %j", (title) => {
    expect(answered(title).ok).toBe(false);
  });

  it("is refused without a block, or without a text in it", () => {
    expect(readTitle("Fix login").ok).toBe(false);
    expect(readTitle(resultBlock({ title: 4 })).ok).toBe(false);
  });
});

/** A factory whose workers run on these: `[adapter, model]`, the foreman first. */
function factory(...workers: [string, string][]) {
  const made = workers.map(
    ([type, model], at) => [`w${at}`, { harness: { type, model } }] as const,
  );
  return {
    foreman: "w0",
    workers: Object.fromEntries(made),
  };
}

describe("the model asked", () => {
  const claude = { defaultHarness: "claude-code" };

  it("is the cheapest one the adapter offers, with the workers' own to fall back on", () => {
    expect(
      titleAgent(factory(["claude-code", "claude-opus-4-8"]), claude, {}),
    ).toEqual({
      adapter: "claude-code",
      models: ["claude-haiku-5-5", "claude-opus-4-8"],
    });
    const codex = titleAgent(factory(["codex", "gpt-5"]), claude, {});
    expect(codex?.adapter).toBe("codex");
    expect(codex?.models[0]).toMatch(/^gpt-/);
  });

  it("is on an adapter the factory's workers use: the machine's default one, else the foreman's", () => {
    const both = factory(["codex", "gpt-5"], ["claude-code", "x"]);
    expect(titleAgent(both, claude, {})?.adapter).toBe("claude-code");
    const none = { defaultHarness: "opencode" };
    expect(titleAgent(both, none, {})?.adapter).toBe("codex");
  });

  it("is a worker's own on an adapter whose models the price table does not know", () => {
    const open = factory(["opencode", "some/model"]);
    expect(titleAgent(open, claude, {})).toEqual({
      adapter: "opencode",
      models: ["some/model"],
    });
  });

  it("is the one the machine names for the adapter, and follows the machine's prices", () => {
    const one = factory(["claude-code", "claude-opus-4-8"]);
    const env = { OFS_CLAUDE_CODE_MODEL: "claude-sonnet-4-6" };
    expect(titleAgent(one, claude, env)?.models).toEqual(["claude-sonnet-4-6"]);
    const prices = {
      models: { "claude-tiny": { input: 0.01, cachedInput: 0, output: 0.01 } },
      aliases: {},
    };
    expect(titleAgent(one, { ...claude, prices }, {})?.models[0]).toBe(
      "claude-tiny",
    );
  });
});
