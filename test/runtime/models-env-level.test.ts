/**
 * `ofs models <adapter> --model <id>` for a model whose reasoning level goes through the agent's
 * environment (`reasoningVia.env`, decision 440), beside the cases where it does not. Through the
 * scripted ACP agent of `test/harness/fixtures/mock-agent.ts`; no real agent and no model.
 */
import { describe, expect, it } from "vitest";
import { defaultConfig, writeConfig } from "../../src/registry/config.js";
import { MOCK_AGENT } from "../harness/helpers.js";
import { cli, useTemp } from "./helpers.js";

const temp = useTemp();

const OPTION = { configOptions: ["effort"], category: "thought_level" };
const OPTION_AND_ENV = { ...OPTION, env: "MOCK_LEVEL_FROM_ENV" };

/** What the command prints for `mock-large`, with an agent that offers the levels or does not. */
async function ask(
  reasoningVia: typeof OPTION,
  agent: "offers levels" | "offers none",
  ...flags: string[]
): Promise<string> {
  const home = temp("home");
  const env = {
    MOCK_STATE_DIR: temp("state"),
    MOCK_EFFORT: agent === "offers none" ? "0" : "1",
  };
  const config = defaultConfig();
  config.adapters = {
    mock: { command: process.execPath, args: [MOCK_AGENT], env, reasoningVia },
  };
  writeConfig(config, { OFS_HOME: home });
  const run = await cli(["models", "mock", "--model", "mock-large", ...flags], {
    home,
  });
  expect(run.code, run.err).toBe(0);
  return run.out;
}

const MODEL_LINES = [
  "adapter mock: 2 models (option `model`)",
  "  mock-small  Mock Small",
  "  mock-large  Mock Large  (selected)",
  "use an id as a worker's `model` (or `workerDefaults.model`) in the factory.",
];

const MODEL_JSON = {
  adapter: "mock",
  option: "model",
  asked: "mock-large",
  selected: "mock-large",
  models: [
    { id: "mock-small", name: "Mock Small", default: false },
    { id: "mock-large", name: "Mock Large", default: false, selected: true },
  ],
};

describe("ofs models --model, an agent that reports no reasoning option", () => {
  it("says the level is passed in the environment and is not checked", async () => {
    expect(await ask(OPTION_AND_ENV, "offers none")).toBe(
      [
        ...MODEL_LINES,
        "it reports no reasoning level option for model mock-large (selected); a reasoning level is passed to the agent in its environment (MOCK_LEVEL_FROM_ENV) and is not checked against a list.",
        "",
      ].join("\n"),
    );
  });

  it("names the variable with --json", async () => {
    const out = await ask(OPTION_AND_ENV, "offers none", "--json");
    expect(JSON.parse(out)).toEqual({
      ...MODEL_JSON,
      levelEnv: "MOCK_LEVEL_FROM_ENV",
    });
  });

  it("still says a level cannot be selected when the adapter has no variable", async () => {
    expect(await ask(OPTION, "offers none")).toBe(
      [
        ...MODEL_LINES,
        "it reports no reasoning level option for model mock-large (selected), so a level cannot be selected for it.",
        "",
      ].join("\n"),
    );
    const asJson = await ask(OPTION, "offers none", "--json");
    expect(JSON.parse(asJson)).toEqual(MODEL_JSON);
  });
});

describe("ofs models --model, an agent that reports its reasoning levels", () => {
  it.each([
    ["with", OPTION_AND_ENV],
    ["without", OPTION],
  ])("prints them, %s a variable for the level", async (_, reasoningVia) => {
    expect(await ask(reasoningVia, "offers levels")).toBe(
      [
        ...MODEL_LINES,
        "reasoning levels (option `effort`, for model mock-large (selected)): low, high, extra; now low",
        "use one as a role's `reasoningLevel` in the machine config, or with `ofs run --effort`.",
        "",
      ].join("\n"),
    );
    const asJson = await ask(reasoningVia, "offers levels", "--json");
    expect(JSON.parse(asJson)).toEqual({
      ...MODEL_JSON,
      levels: {
        option: "effort",
        values: ["low", "high", "extra"],
        current: "low",
      },
    });
  });
});
