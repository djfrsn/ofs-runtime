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

const temp = useTemp("file");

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
    // The same agent behind an adapter that also passes the model in the environment, which this
    // one does not read either: nothing it says confirms the model, whatever route is used.
    "mock-sticky-env": {
      ...mock({ MOCK_STATE_DIR: stateDir, MOCK_MODELS: "sticky-blind" }),
      modelVia: {
        configOptions: ["model"],
        category: "model",
        env: "MOCK_MODEL",
      },
    },
    // An adapter that takes the model in the environment and whose agent reports no option.
    "mock-env-model": {
      ...mock({ MOCK_STATE_DIR: stateDir, MOCK_MODELS: "0" }),
      modelVia: {
        configOptions: [],
        category: "no-such-category",
        env: "MOCK_MODEL",
      },
    },
    // An adapter like Claude's: the model goes in the environment *and* the agent reports a
    // model option, whose value is the name the agent itself uses for that model.
    "mock-env-option": {
      ...mock({ MOCK_STATE_DIR: stateDir }),
      modelVia: {
        configOptions: ["model"],
        category: "model",
        env: "MOCK_MODEL",
      },
    },
    // An agent that reports which model it is on and offers no list to change it with: the
    // value still identifies the model, so the levels are labelled with it and not with a
    // request. `MOCK_MODELS=one` reports the option with its current value and no choices.
    "mock-one-model": {
      ...mock({ MOCK_STATE_DIR: stateDir, MOCK_MODELS: "one" }),
      modelVia: {
        configOptions: ["model"],
        category: "model",
        env: "MOCK_MODEL",
      },
    },
    // The model in the environment, and an agent that reports neither a model list nor levels:
    // nothing but the lines of this command can say which model the session is on.
    "mock-env-bare": {
      ...mock({ MOCK_STATE_DIR: stateDir, MOCK_MODELS: "0" }),
      modelVia: {
        configOptions: [],
        category: "no-such-category",
        env: "MOCK_MODEL",
      },
      reasoningVia: { configOptions: [], category: "no-such-category" },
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

let shared: string | undefined;

/** The home of the tests that look at what the command says: it reads a home and changes nothing in it. */
function sharedHome(): string {
  shared ??= home(temp("state"));
  return shared;
}

let listing: ReturnType<typeof cli> | undefined;

/** `ofs models mock`, run once for the tests that each read a part of what it prints. */
function listed(): ReturnType<typeof cli> {
  listing ??= cli(["models", "mock"], { home: sharedHome() });
  return listing;
}

describe.concurrent("ofs models", () => {
  it("lists the models the agent reports, marking the default", async () => {
    const run = await listed();
    expect(run.err).toBe("");
    expect(run.code).toBe(0);
    expect(run.out).toContain("adapter mock: 2 models (option `model`)");
    expect(run.out).toContain("mock-small  Mock Small  (default)");
    expect(run.out).toContain("mock-large  Mock Large");
    expect(run.out).toContain("use an id as a worker's `model`");
  });

  // So a person can see which levels a role's `reasoningLevel` and `ofs run --effort` may name.
  it("lists the reasoning levels the agent offers for that session", async () => {
    const run = await listed();
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain(
      "reasoning levels (option `effort`, for model mock-small): low, high; now low",
    );
    expect(run.out).toContain("`ofs run --effort`");
  });

  it("says so when the agent offers no reasoning level option", async () => {
    const run = await cli(["models", "mock-no-levels"], {
      home: sharedHome(),
    });
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain("it reports no reasoning level option");
  });

  it("prints them as JSON with --json", async () => {
    const run = await cli(["models", "mock", "--json"], {
      home: sharedHome(),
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
      home: sharedHome(),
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
      home: sharedHome(),
    });
    expect(run.code).toBe(1);
    expect(run.err).toContain("Agent `mock-exits` stopped (exit code 7)");
  });

  it("reports an agent that is not signed in and says who signs in", async () => {
    const run = await cli(["models", "mock-signed-out"], {
      home: sharedHome(),
    });
    expect(run.code).toBe(1);
    expect(run.err).toContain("Agent `mock-signed-out` is not signed in.");
    expect(run.err).toContain("the runtime never signs in");
  });

  it("reports an agent that is not installed, naming what to do", async () => {
    const run = await cli(["models", "mock-missing"], {
      home: sharedHome(),
    });
    expect(run.code).toBe(1);
    expect(run.err).toContain(
      "ofs-agent-that-is-not-installed-anywhere not found on PATH",
    );
    expect(run.err).toContain("adapters.mock-missing.command");
  });

  it("rejects an unknown adapter with the list of known ones", async () => {
    const run = await cli(["models", "nope"], { home: sharedHome() });
    expect(run.code).toBe(2);
    expect(run.err).toContain("no adapter `nope`");
    expect(run.err).toContain("claude-code");
    expect(run.err).toContain("mock-no-models");
  });
});

// Some agents offer the levels only for the model in use (Codex offers them after a model is
// chosen), so a person must be able to ask for the model their task will really run on.
describe.concurrent("ofs models --model", () => {
  // The scripted agent offers `extra` for `mock-large` only, so a command that read the levels
  // from the session's first answer (before the model was selected) would fail here.
  it("selects the model first, so the levels are the ones that model offers", async () => {
    const run = await cli(["models", "mock", "--model", "mock-large"], {
      home: sharedHome(),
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
      { home: sharedHome() },
    );
    expect(run.code, run.err).toBe(0);
    expect(JSON.parse(run.out)).toEqual({
      adapter: "mock",
      option: "model",
      asked: "mock-large",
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
    const run = await listed();
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain("mock-small  Mock Small  (default)");
    expect(run.out).toContain("for model mock-small): low, high;");
    expect(run.out).not.toContain("(selected)");
  });
});

// How the model gets selected follows the adapter: through its environment variable when it has
// one (the agent process is started with it), else through the model config option.
describe.concurrent("ofs models --model, the way the adapter selects one", () => {
  // An agent that answers the request and still reports the model it had selected nothing: the
  // levels read after that answer would be another model's, so the command fails as a turn does.
  it("refuses an agent that answers the request without switching", async () => {
    const run = await cli(["models", "mock-sticky", "--model", "mock-large"], {
      home: sharedHome(),
    });
    expect(run.code).toBe(1);
    expect(run.err).toContain(
      "did not switch to model `mock-large` (it reports `mock-small`)",
    );
    // Nothing of the session was printed: no level list for a model it is not on.
    expect(run.out).toBe("");
  });

  // An agent that reports no model option confirms no model, so an id given to it through the
  // environment is reported as what was **asked for** and never as the session's model. The
  // levels still prove the variable reached the agent: the scripted agent opens the session on
  // `MOCK_MODEL`, and only `mock-large` offers `extra`.
  it("names the id it passed, not a model, when nothing confirms one", async () => {
    const run = await cli(
      ["models", "mock-env-model", "--model", "mock-large"],
      { home: sharedHome() },
    );
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain("it takes the model from MOCK_MODEL");
    expect(run.out).toContain(
      "for model the one the agent chose for the requested mock-large, which it does not report): low, high, extra",
    );
    const asJson = await cli(
      ["models", "mock-env-model", "--model", "mock-large", "--json"],
      { home: sharedHome() },
    );
    const record = parseJson(
      z.looseObject({
        asked: z.string(),
        selected: z.string().optional(),
        default: z.string().optional(),
      }),
      asJson.out,
    );
    expect(record.asked).toBe("mock-large");
    // Nothing reported it, so nothing claims it: a reader cannot take `asked` for the model.
    expect(record.selected).toBeUndefined();
    expect(record.default).toBeUndefined();
  });

  // The failure the honest shape prevents: this agent keeps `mock-small` for an id it cannot
  // resolve, so an output that called `mock-hoge` the selected model would label `mock-small`'s
  // levels with a model the session never ran.
  it("does not call an id the agent could not use the session's model", async () => {
    const run = await cli(
      ["models", "mock-env-model", "--model", "mock-hoge"],
      { home: sharedHome() },
    );
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain("the requested mock-hoge");
    expect(run.out).not.toContain("mock-hoge (selected)");
    // `mock-small` is what the agent kept, and `extra` is a level only `mock-large` offers.
    expect(run.out).toContain("low, high;");
    expect(run.out).not.toContain("extra");
  });

  // An agent that reports the model it is on and lists nothing to change it with still says
  // which model that is, so the levels are labelled with the agent's own answer and not with
  // the id that was requested.
  it("labels the levels with the model a picker reports even when it lists no choices", async () => {
    const run = await cli(["models", "mock-one-model"], {
      home: sharedHome(),
    });
    expect(run.code, run.err).toBe(0);
    // Not `the agent's own`: the option carries the name, with nothing to choose from.
    expect(run.out).toContain("for model mock-small): low, high;");
    expect(run.out).not.toContain("the agent's own");
    const asJson = await cli(["models", "mock-one-model", "--json"], {
      home: sharedHome(),
    });
    expect(
      parseJson(z.looseObject({ default: z.string() }), asJson.out).default,
    ).toBe("mock-small");
  });

  // The same adapter with an agent that reports no levels either: the only line it prints must
  // still name the id the command was asked about.
  it("names it even when the agent reports neither a model list nor levels", async () => {
    const run = await cli(
      ["models", "mock-env-bare", "--model", "mock-large"],
      {
        home: sharedHome(),
      },
    );
    expect(run.code, run.err).toBe(0);
    expect(run.out).toContain("no reasoning level option for model the one");
    expect(run.out).toContain("the requested mock-large");
    expect(run.out).not.toContain("the agent's own");
  });
});

// An id given to an agent is a request; the model is what the agent itself reports. The two are
// named apart, and the environment route is never read as proof that the request took.
describe.concurrent("ofs models --model, the id asked for and the model reported", () => {
  // An agent that moves to a name of its own for the id it was given is on that model, and the
  // command names the two apart: Claude takes `claude-sonnet-4-5` and its picker reports
  // `sonnet`, so the levels are `sonnet`'s and the request is still named beside it.
  it("reports the name the agent gives the model it was passed", async () => {
    const run = await cli(["models", "mock", "--model", "mock-large-alias"], {
      home: sharedHome(),
    });
    expect(run.code, run.err).toBe(0);
    // The agent reports `mock-large` for the alias, and the levels are that model's.
    expect(run.out).toContain("mock-large  Mock Large  (selected)");
    expect(run.out).toContain(
      "for model mock-large, which the agent reports for the requested mock-large-alias): low, high, extra",
    );
    const asJson = await cli(
      ["models", "mock", "--model", "mock-large-alias", "--json"],
      { home: sharedHome() },
    );
    const record = parseJson(
      z.looseObject({
        asked: z.string(),
        selected: z.string(),
        default: z.string().optional(),
      }),
      asJson.out,
    );
    expect(record.asked).toBe("mock-large-alias");
    expect(record.selected).toBe("mock-large");
    expect(record.default).toBeUndefined();
  });

  // The same id where the environment already put the session on the name it resolves to, so the
  // answer leaves the option where it was — what Claude does with `claude-opus-5-5` and `opus`.
  // The agent accepted the request for an id its picker does not list, so the environment had
  // selected it (decision 390), and a turn takes the identical reply.
  it("takes an id the environment had already put the session on, under the agent's own name", async () => {
    const run = await cli(
      ["models", "mock-env-option", "--model", "mock-large-alias"],
      { home: sharedHome() },
    );
    expect(run.err).toBe("");
    expect(run.code).toBe(0);
    expect(run.out).toContain("mock-large");
  });

  // The other side of the same adapter: the variable could not place the id, so the picker is
  // asked for it as well and refuses it. The command fails on the id rather than listing the
  // levels of the model the agent kept — which is the model the user did not ask about.
  it("refuses an id the picker will not take, though the variable carried it", async () => {
    const run = await cli(
      ["models", "mock-env-option", "--model", "mock-hoge"],
      { home: sharedHome() },
    );
    expect(run.code).toBe(1);
    expect(run.err).toContain("rejected model `mock-hoge`");
    expect(run.err).toContain("mock-small, mock-large");
    // Nothing of the session was printed: no levels of a model it was not asked about.
    expect(run.out).toBe("");
  });

  // The reason the environment is never read as proof: this agent ignores the variable *and*
  // answers its picker while keeping the model it had. The id is one the picker lists, so an
  // unchanged answer is a failure to select — the command says so rather than printing a model.
  it("refuses when the agent keeps its own model, variable or not", async () => {
    const run = await cli(
      ["models", "mock-sticky-env", "--model", "mock-large"],
      { home: sharedHome() },
    );
    expect(run.code).toBe(1);
    expect(run.err).toContain(
      "did not switch to model `mock-large` (it reports `mock-small`)",
    );
    expect(run.out).toBe("");
  });

  it("refuses when the agent offers no model option to select one with", async () => {
    const run = await cli(
      ["models", "mock-no-models", "--model", "mock-large"],
      { home: sharedHome() },
    );
    expect(run.code).toBe(1);
    expect(run.err).toContain(
      "offers no model option, so model `mock-large` cannot be selected",
    );
  });

  it("reports a model the agent does not offer, listing the ids it does", async () => {
    const run = await cli(["models", "mock", "--model", "mock-huge"], {
      home: sharedHome(),
    });
    expect(run.code).toBe(1);
    expect(run.err).toContain("rejected model `mock-huge`");
    expect(run.err).toContain("mock-small, mock-large");
  });
});
