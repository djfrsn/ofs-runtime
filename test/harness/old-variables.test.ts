// @module-tag ordinary
/**
 * The two old variables that say what `OFS_HARNESSES` and `OFS_OPENCODE_MODEL` say: each works as
 * before for one version, and what `ofs doctor` tells a person to write gives the same choice.
 */
import { describe, expect, it } from "vitest";
import { builtinAdapters } from "../../src/harness/adapters.js";
import { chooseHarness } from "../../src/harness/env.js";
import { oldVariables } from "../../src/harness/old-variables.js";

const KNOWN = Object.keys(builtinAdapters());
const choose = (env: NodeJS.ProcessEnv, configured?: string) =>
  chooseHarness(configured, env, (type) => ({
    known: KNOWN.includes(type),
    strip: builtinAdapters()[type]?.stripEnv ?? [],
    missing: () => undefined,
  }));
const said = (env: NodeJS.ProcessEnv, configured?: string) =>
  oldVariables(env, choose(env, configured), KNOWN).map(
    ({ name, instead }) => `${name}: ${instead}`,
  );

const MODEL = { OFS_OPENCODE_MODEL: "local/made-up-model" };
const TOKEN = { CLAUDE_CODE_OAUTH_TOKEN: "x" };

describe("OFS_OPENCODE_MODEL alone", () => {
  it("sets opencode up, beside another agent too", () => {
    expect(choose(MODEL)).toMatchObject({
      type: "opencode",
      by: "OFS_OPENCODE_MODEL",
      setUp: ["opencode"],
    });
    expect(choose(MODEL).problem).toBeUndefined();
    expect(choose({ ...MODEL, ...TOKEN }).setUp).toEqual([
      "claude-code",
      "opencode",
    ]);
    expect(said({ ...MODEL, OFS_HARNESSES: "opencode" })).toEqual([]);
  });

  it("does not where the old switch says no, as before", () => {
    for (const no of ["0", "false"])
      expect(choose({ ...MODEL, OFS_USE_OPENCODE: no }).source).toBe("default");
  });
});

interface Case {
  what: string;
  before: NodeJS.ProcessEnv;
  /** `defaultHarness` of the machine config. */
  configured?: string;
  words: string[];
  /** The environment of a person who did what the words say. */
  after: NodeJS.ProcessEnv;
}

const CASES: Case[] = [
  {
    what: "a named agent",
    before: { OFS_DEFAULT_HARNESS: "codex", ...TOKEN },
    words: ["OFS_DEFAULT_HARNESS: write OFS_HARNESSES=codex in its place"],
    after: { OFS_HARNESSES: "codex", ...TOKEN },
  },
  {
    what: "a named agent beside a list",
    before: {
      OFS_DEFAULT_HARNESS: "codex",
      OFS_HARNESSES: "claude-code,codex,antigravity",
    },
    words: [
      "OFS_DEFAULT_HARNESS: write OFS_HARNESSES=codex,claude-code,antigravity in its place and in place of the OFS_HARNESSES you have",
    ],
    after: { OFS_HARNESSES: "codex,claude-code,antigravity" },
  },
  {
    what: "a named agent that defaultHarness wins over",
    before: { OFS_DEFAULT_HARNESS: "codex" },
    configured: "claude-code",
    words: [
      "OFS_DEFAULT_HARNESS: remove it: defaultHarness in the machine config wins over it",
    ],
    after: {},
  },
  {
    what: "the switch with a model",
    before: { OFS_USE_OPENCODE: "1", ...MODEL, ...TOKEN },
    words: [
      "OFS_USE_OPENCODE: remove it and keep the line OFS_OPENCODE_MODEL=..., which alone sets opencode up",
    ],
    after: { ...MODEL, ...TOKEN },
  },
  {
    what: "the switch without a model on a machine whose config names opencode",
    before: { OFS_USE_OPENCODE: "1" },
    configured: "opencode",
    words: [
      "OFS_USE_OPENCODE: remove it: defaultHarness in the machine config names opencode",
    ],
    after: {},
  },
  {
    what: "the switch that says no, with a model",
    before: { OFS_USE_OPENCODE: "0", ...MODEL, ...TOKEN },
    words: [
      "OFS_USE_OPENCODE: remove it and OFS_OPENCODE_MODEL, which alone sets opencode up",
    ],
    after: TOKEN,
  },
  {
    what: "the switch that says no, with opencode listed",
    before: {
      OFS_USE_OPENCODE: "0",
      OFS_HARNESSES: "codex,opencode",
      ...MODEL,
    },
    words: ["OFS_USE_OPENCODE: remove it: it changes nothing"],
    after: { OFS_HARNESSES: "codex,opencode", ...MODEL },
  },
  {
    what: "both",
    before: {
      OFS_DEFAULT_HARNESS: "opencode",
      OFS_USE_OPENCODE: "1",
      ...MODEL,
    },
    words: [
      "OFS_DEFAULT_HARNESS: write OFS_HARNESSES=opencode in its place",
      "OFS_USE_OPENCODE: remove it and keep the line OFS_OPENCODE_MODEL=..., which alone sets opencode up",
    ],
    after: { OFS_HARNESSES: "opencode", ...MODEL },
  },
];

describe("what to write in place of an old variable", () => {
  it.each(CASES)(
    "$what: the words, and the same agents and models after them",
    ({ before, configured, words, after }) => {
      expect(said(before, configured)).toEqual(words);
      const { type, setUp, models } = choose(before, configured);
      expect(choose(after, configured)).toMatchObject({ type, setUp, models });
      expect(said(after, configured)).toEqual([]);
    },
  );

  it("asks for what is missing: the model of the switch, the right name of an unknown agent", () => {
    expect(said({ OFS_USE_OPENCODE: "1" })).toEqual([
      "OFS_USE_OPENCODE: write OFS_OPENCODE_MODEL=<model> in its place, with a name from `ofs models opencode`",
    ]);
    expect(said({ OFS_DEFAULT_HARNESS: "codx" })).toEqual([
      "OFS_DEFAULT_HARNESS: write OFS_HARNESSES=<agent> in its place, with the name of an adapter of this machine",
    ]);
  });
});
