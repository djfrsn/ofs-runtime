/**
 * `ofs models <adapter>`: the models and the reasoning levels an adapter's agent reports, through
 * the scripted ACP agent of `test/harness/fixtures/mock-agent.ts`. No real agent and no model
 * are involved. Everything goes through the command, never through a helper of its own.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  defaultConfig,
  writeConfig,
  type MachineConfig,
} from "../../src/registry/config.js";
import { MOCK_AGENT } from "../harness/helpers.js";
import { cli, useTemp, parseJson, present } from "./helpers.js";

const temp = useTemp();

/** An adapter that runs the mock agent with the given environment. */
function mock(env: Record<string, string>) {
  return { command: process.execPath, args: [MOCK_AGENT], env };
}

/** A machine config whose adapters are all the mock agent, each with its own behaviour. */
function home(stateDir: string): string {
  const dir = temp("home");
  const config: MachineConfig = defaultConfig();
  config.adapters = {
    mock: mock({ MOCK_STATE_DIR: stateDir }),
    "mock-no-models": mock({ MOCK_MODELS: "0" }),
    // An adapter whose reasoning route points at an option this agent does not report.
    "mock-no-levels": {
      ...mock({ MOCK_STATE_DIR: stateDir }),
      reasoningVia: { configOptions: [], category: "no-such-category" },
    },
    // An agent that answers `session/set_config_option` and keeps the model it had.
    "mock-sticky": mock({ MOCK_STATE_DIR: stateDir, MOCK_MODELS: "sticky" }),
    // An agent that takes the change and reports a name of its own for the model.
    "mock-alias": mock({ MOCK_STATE_DIR: stateDir, MOCK_MODELS: "alias" }),
    // An adapter that takes the model in the environment and whose agent reports no option.
    "mock-env-model": {
      ...mock({ MOCK_STATE_DIR: stateDir, MOCK_MODELS: "0" }),
      modelVia: {
        configOptions: [],
        category: "no-such-category",
        env: "MOCK_MODEL",
      },
    },
    "mock-exits": mock({ MOCK_EXIT: "7" }),
    "mock-signed-out": mock({ MOCK_AUTH: "required" }),
    "mock-missing": {
      command: "ofs-agent-that-is-not-installed-anywhere",
      args: [],
      env: {},
    },
  };
  writeConfig(config, { OFS_HOME: dir });
  return dir;
}

describe("ofs models", () => {
  it("lists the models the agent reports, marking the default", async () => {
    const run = await cli(["models", "mock"], { home: home(temp("state")) });
    expect(run.err).toBe("");
    expect(run.code).toBe(0);
    expect(run.out).toContain("adapter mock: 2 models (option `model`)");
    expect(run.out).toContain("mock-small  Mock Small  (default)");
    expect(run.out).toContain("mock-large  Mock Large");
    expect(run.out).toContain("use an id as a worker's `model`");
  });

  // So a person can see which levels a role's `reasoningLevel` and `ofs run --effort` may name.
  it("lists the reasoning levels the agent offers for that session", async () => {
    const run = await cli(["models", "mock"], { home: home(temp("state")) });
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain(
      "reasoning levels (option `effort`, for model mock-small): low, high; now low",
    );
    expect(run.out).toContain("`ofs run --effort`");
  });

  it("says so when the agent offers no reasoning level option", async () => {
    const run = await cli(["models", "mock-no-levels"], {
      home: home(temp("state")),
    });
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain("it reports no reasoning level option");
  });

  it("prints them as JSON with --json", async () => {
    const run = await cli(["models", "mock", "--json"], {
      home: home(temp("state")),
    });
    expect(run.code).toBe(0);
    expect(JSON.parse(run.out)).toEqual({
      adapter: "mock",
      option: "model",
      default: "mock-small",
      models: [
        { id: "mock-small", name: "Mock Small", default: true },
        { id: "mock-large", name: "Mock Large", default: false },
      ],
      levels: { option: "effort", values: ["low", "high"], current: "low" },
    });
  });

  it("sends no prompt, opens the session in an empty temporary directory and removes it", async () => {
    const stateDir = temp("state");
    const run = await cli(["models", "mock"], {
      home: home(stateDir),
      cwd: temp("elsewhere"),
    });
    expect(run.code).toBe(0);
    const files = readdirSync(stateDir);
    expect(files).toHaveLength(1);
    const session = parseJson(
      z.looseObject({
        cwd: z.string(),
        prompts: z.array(z.string()),
        cost: z.number(),
        mcp: z.array(z.string()),
      }),
      readFileSync(
        join(stateDir, present(files[0], "the session file")),
        "utf8",
      ),
    );
    expect(session.prompts).toEqual([]);
    expect(session.cost).toBe(0);
    expect(session.mcp).toEqual([]);
    expect(session.cwd).toContain("ofs-models-");
    expect(existsSync(session.cwd)).toBe(false);
  });

  it("says so and exits 0 when the agent reports no model list", async () => {
    const run = await cli(["models", "mock-no-models"], {
      home: home(temp("state")),
    });
    expect(run.code).toBe(0);
    expect(run.out).toContain(
      "adapter mock-no-models reports no model list for a new session.",
    );
    expect(run.out).toContain(
      "a worker's `model` cannot be selected for this adapter",
    );
  });

  it("reports an agent that exits early", async () => {
    const run = await cli(["models", "mock-exits"], {
      home: home(temp("state")),
    });
    expect(run.code).toBe(1);
    expect(run.err).toContain("Agent `mock-exits` stopped (exit code 7)");
  });

  it("reports an agent that is not signed in and says who signs in", async () => {
    const run = await cli(["models", "mock-signed-out"], {
      home: home(temp("state")),
    });
    expect(run.code).toBe(1);
    expect(run.err).toContain("Agent `mock-signed-out` is not signed in.");
    expect(run.err).toContain("the runtime never signs in");
  });

  it("reports an agent that is not installed, naming what to do", async () => {
    const run = await cli(["models", "mock-missing"], {
      home: home(temp("state")),
    });
    expect(run.code).toBe(1);
    expect(run.err).toContain(
      "ofs-agent-that-is-not-installed-anywhere not found on PATH",
    );
    expect(run.err).toContain("adapters.mock-missing.command");
  });

  it("rejects an unknown adapter with the list of known ones", async () => {
    const run = await cli(["models", "nope"], { home: home(temp("state")) });
    expect(run.code).toBe(2);
    expect(run.err).toContain("no adapter `nope`");
    expect(run.err).toContain("claude-code");
    expect(run.err).toContain("mock-no-models");
  });
});

// Some agents offer the levels only for the model in use (Codex offers them after a model is
// chosen), so a person must be able to ask for the model their task will really run on.
describe("ofs models --model", () => {
  // The scripted agent offers `extra` for `mock-large` only, so a command that read the levels
  // from the session's first answer (before the model was selected) would fail here.
  it("selects the model first, so the levels are the ones that model offers", async () => {
    const run = await cli(["models", "mock", "--model", "mock-large"], {
      home: home(temp("state")),
    });
    expect(run.code, run.err).toBe(0);
    // The marker says this model was selected for the inspection, not that the agent prefers it.
    expect(run.out).toContain("mock-large  Mock Large  (selected)");
    expect(run.out).toContain(
      "reasoning levels (option `effort`, for model mock-large (selected)): low, high, extra",
    );
  });

  // A reader of the JSON must be able to tell the model this command selected from the one the
  // agent would have used: there is no `default` at all on a run with `--model`.
  it("reports the selected model as selected, never as the agent's default, with --json", async () => {
    const run = await cli(
      ["models", "mock", "--model", "mock-large", "--json"],
      { home: home(temp("state")) },
    );
    expect(run.code, run.err).toBe(0);
    expect(JSON.parse(run.out)).toEqual({
      adapter: "mock",
      option: "model",
      selected: "mock-large",
      models: [
        { id: "mock-small", name: "Mock Small", default: false },
        {
          id: "mock-large",
          name: "Mock Large",
          default: false,
          selected: true,
        },
      ],
      levels: {
        option: "effort",
        values: ["low", "high", "extra"],
        current: "low",
      },
    });
  });

  it("leaves the session on the agent's own model without it, and says so", async () => {
    const run = await cli(["models", "mock"], { home: home(temp("state")) });
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain("mock-small  Mock Small  (default)");
    expect(run.out).toContain("for model mock-small): low, high;");
    expect(run.out).not.toContain("(selected)");
  });

  // An agent that answers the request and still reports the model it had selected nothing: the
  // levels read after that answer would be another model's, so the command fails as a turn does.
  it("refuses an agent that answers the request without switching", async () => {
    const run = await cli(["models", "mock-sticky", "--model", "mock-large"], {
      home: home(temp("state")),
    });
    expect(run.code).toBe(1);
    expect(run.err).toContain(
      "did not switch to model `mock-large` (it reports `mock-small`)",
    );
    // Nothing of the session was printed: no level list for a model it is not on.
    expect(run.out).toBe("");
  });

  // The other side of the same check, through the command too: an agent that resolves the id to
  // a name of its own did switch, and what it reports is the model the levels are printed for.
  it("takes a model the agent resolved to a name of its own as selected", async () => {
    const run = await cli(["models", "mock-alias", "--model", "mock-large"], {
      home: home(temp("state")),
    });
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain("for model mock-large-alias (selected)");
    const asJson = await cli(
      ["models", "mock-alias", "--model", "mock-large", "--json"],
      { home: home(temp("state")) },
    );
    const record = parseJson(
      z.looseObject({ selected: z.string(), default: z.string().optional() }),
      asJson.out,
    );
    expect(record.selected).toBe("mock-large-alias");
    expect(record.default).toBeUndefined();
  });

  // An adapter that passes the model in the environment has it from the moment the process
  // starts, so there is nothing to select and nothing to refuse — but the lines must still name
  // the model they are about, and not call it "the agent's own".
  it("names the model it was given when the adapter takes it in the environment", async () => {
    const run = await cli(
      ["models", "mock-env-model", "--model", "mock-large"],
      { home: home(temp("state")) },
    );
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain("it takes the model from MOCK_MODEL");
    expect(run.out).toContain("for model mock-large (selected)");
    expect(run.out).not.toContain("the agent's own");
    const asJson = await cli(
      ["models", "mock-env-model", "--model", "mock-large", "--json"],
      { home: home(temp("state")) },
    );
    const record = parseJson(
      z.looseObject({ selected: z.string(), default: z.string().optional() }),
      asJson.out,
    );
    expect(record.selected).toBe("mock-large");
    expect(record.default).toBeUndefined();
  });

  it("refuses when the agent offers no model option to select one with", async () => {
    const run = await cli(
      ["models", "mock-no-models", "--model", "mock-large"],
      { home: home(temp("state")) },
    );
    expect(run.code).toBe(1);
    expect(run.err).toContain(
      "offers no model option, so model `mock-large` cannot be selected",
    );
  });

  it("reports a model the agent does not offer, listing the ids it does", async () => {
    const run = await cli(["models", "mock", "--model", "mock-huge"], {
      home: home(temp("state")),
    });
    expect(run.code).toBe(1);
    expect(run.err).toContain("rejected model `mock-huge`");
    expect(run.err).toContain("mock-small, mock-large");
  });
});
