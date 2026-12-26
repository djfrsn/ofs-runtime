// @module-tag protection
/**
 * The environment of a command the runtime runs for a factory: a stage's `x-ofs.checks`, a
 * gate's `x-ofs.openIf` and a command stage's `x-ofs.run`. Their output is logged and put into
 * the agent's next prompt, so they get a cleaned environment, never the runtime's own
 * (docs/config.md).
 */
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  buildCommandEnv,
  commandEnvNames,
} from "../../src/exec/command-env.js";
import { RESERVED_ENV_NAMES } from "../../src/exec/command-stage.js";
import { FINALLY_RESERVED_ENV_NAMES } from "../../src/exec/finally-steps.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { drive, makeFactory, useTempHome, type StageSpec } from "./helpers.js";
import type { EffectiveFactory, JsonObject } from "../../src/model/types.js";

const ctx = useTempHome();

/** Names this test puts into the runtime's own environment; removed again after each test. */
const OWN = [
  "OFS_TEST_SECRET",
  "OFS_TEST_PASSED",
  "OFS_TEST_PREFIX_ONE",
] as const;

afterEach(() => {
  for (const name of OWN) delete process.env[name];
});

/** Prints the names of its own environment, one line, so the check's output holds them. */
const PRINT_NAMES = `node -p "Object.keys(process.env).sort().join(' ')"`;

/** Opens the gate only when `OFS_TEST_SECRET` is not in the command's environment. */
const SECRET_HIDDEN = `node -e "process.exit(process.env.OFS_TEST_SECRET === undefined ? 0 : 1)"`;

function factory(
  home: string,
  stage: JsonObject,
  gate?: string,
): EffectiveFactory {
  const work: StageSpec = {
    worker: "foreman",
    outputs: "Nothing in particular.",
    x: stage,
    to: "end",
  };
  if (gate !== undefined) {
    work.gates = {
      check_env: {
        prompt: "The command decided.",
        outputs: "Free text.",
        x: { openIf: { run: gate } },
      },
    };
  }
  return makeFactory({
    name: "command-env",
    root: `${home}/checkouts/command-env`,
    workers: { foreman: { role: "foreman" } },
    blueprint: { worker: "foreman", start: "work", stages: { work } },
  });
}

interface Run {
  /** The names the check command saw. */
  names: string[];
  /** Whether the `openIf` gate opened (it opens when the secret was hidden). */
  opened: boolean;
}

async function run(
  pass: readonly string[],
  options: { gate?: string } = {},
): Promise<Run> {
  const effective = factory(
    ctx.home,
    { checks: [{ name: "env", run: PRINT_NAMES }] },
    options.gate,
  );
  const store = Store.open(effective);
  const executor = new Executor({
    factory: effective,
    store,
    driver: new FakeAgent(
      scriptTable([{ kind: "stage", reply: reply.done({ ok: true }) }]),
      { sessions: store.sessions },
    ),
    commands: { pass },
  });
  const task = executor.createTask("Run the check.");
  const { outcome } = await drive(executor, task.id, [
    { gate: "check_env", text: "noted" },
  ]);
  expect(outcome.failureReason).toBeUndefined();
  const events = store.events(task.id);
  const ran = events.find((e) => e.type === "check.ran");
  if (ran?.type !== "check.ran") throw new Error("no check.ran event");
  const evaluated = events.find((e) => e.type === "gate.evaluated");
  const result: Run = {
    names: store.readText(ran.payload.output).trim().split(/\s+/),
    opened:
      evaluated?.type === "gate.evaluated" ? evaluated.payload.open : false,
  };
  store.close();
  return result;
}

/** The same, for a stage whose work is a command (`x-ofs.run`). */
const PRINT_NAMES_TO_FILE = `node -p 'JSON.stringify({ names: Object.keys(process.env).sort().join(" ") })' > "$OFS_OUTPUTS_FILE"`;

/**
 * Runs a factory whose one stage is a command stage and gives the names its command saw.
 * `extra` is an embedder's `ExecutorOptions.env`: it reaches a check, never a command stage.
 */
async function runCommandStage(
  pass: readonly string[],
  extra: NodeJS.ProcessEnv = {},
): Promise<string[]> {
  const effective = factory(ctx.home, {
    run: { shell: "sh", command: PRINT_NAMES_TO_FILE, env: { LABEL: "set" } },
  });
  const store = Store.open(effective);
  const executor = new Executor({
    factory: effective,
    store,
    driver: new FakeAgent(scriptTable([]), { sessions: store.sessions }),
    commands: { pass },
    env: extra,
  });
  const task = executor.createTask("Run the command.");
  const { outcome } = await drive(executor, task.id, []);
  expect(outcome.failureReason).toBeUndefined();
  const accepted = store
    .events(task.id)
    .find((e) => e.type === "output.accepted");
  const outputs =
    accepted?.type === "output.accepted" ? accepted.payload.outputs : {};
  const names = Names.parse(outputs).names;
  store.close();
  return names.split(" ");
}

/** The outputs the command wrote: the names of its environment, in one string. */
const Names = z.object({ names: z.string() });

describe("the environment of a command stage", () => {
  it("does not hold a variable that is in neither group", async () => {
    process.env["OFS_TEST_SECRET"] = "a-credential";
    expect(await runCommandStage([])).not.toContain("OFS_TEST_SECRET");
  });

  it("holds the variables a shell and the common tools need", async () => {
    const names = await runCommandStage([]);
    expect(names).toContain("PATH");
    expect(names).toContain("HOME");
  });

  it("holds a name the machine passes through", async () => {
    process.env["OFS_TEST_PASSED"] = "1";
    expect(await runCommandStage(["OFS_TEST_PASSED"])).toContain(
      "OFS_TEST_PASSED",
    );
  });

  it("holds what the runtime sets for the command and the stage's own env", async () => {
    const names = await runCommandStage([]);
    expect(names).toContain("OFS_TASK_ID");
    expect(names).toContain("OFS_STAGE");
    expect(names).toContain("OFS_TASK_BRANCH");
    expect(names).toContain("OFS_OUTPUTS_FILE");
    expect(names).toContain("LABEL");
  });

  // An embedder's extra (a benchmark trial passes the runtime's whole environment there) is for
  // a check; a command stage gets the cleaned environment and the runtime's own variables only.
  it("does not hold an embedder's extra environment", async () => {
    const names = await runCommandStage([], {
      OFS_TEST_SECRET: "a-credential",
    });
    expect(names).not.toContain("OFS_TEST_SECRET");
  });
});

describe("the environment of a check command", () => {
  it("does not hold a variable that is in neither group", async () => {
    process.env["OFS_TEST_SECRET"] = "a-credential";
    const { names } = await run([]);
    expect(names).not.toContain("OFS_TEST_SECRET");
  });

  it("holds the variables a shell and the common tools need", async () => {
    const { names } = await run([]);
    expect(names).toContain("PATH");
    // Windows names the user's folder USERPROFILE and has no HOME of its own.
    expect(names).toContain(
      process.platform === "win32" ? "USERPROFILE" : "HOME",
    );
  });

  it("holds a name on the pass list, and one a prefix matches", async () => {
    process.env["OFS_TEST_PASSED"] = "1";
    process.env["OFS_TEST_PREFIX_ONE"] = "1";
    const { names } = await run(["OFS_TEST_PASSED", "OFS_TEST_PREFIX_*"]);
    expect(names).toContain("OFS_TEST_PASSED");
    expect(names).toContain("OFS_TEST_PREFIX_ONE");
  });

  it("does not hold a name on the pass list that the runtime itself lacks", async () => {
    const { names } = await run(["OFS_TEST_ABSENT"]);
    expect(names).not.toContain("OFS_TEST_ABSENT");
  });

  it("holds the variables the runtime sets for the command itself", async () => {
    const { names } = await run([]);
    expect(names).toContain("OFS_TASK_ID");
    expect(names).toContain("OFS_STAGE");
  });
});

describe("the environment of an openIf command", () => {
  it("is cleaned under the same rule", async () => {
    process.env["OFS_TEST_SECRET"] = "a-credential";
    const { opened } = await run([], { gate: SECRET_HIDDEN });
    expect(opened).toBe(true);
  });
});

describe("the fixed list", () => {
  const parent = {
    PATH: "/usr/bin",
    HOME: "/home/person",
    LC_ALL: "C",
    LC_TIME: "C",
    ANTHROPIC_API_KEY: "secret",
    NPM_CONFIG_REGISTRY: "https://registry.example.invalid",
    EMPTY: undefined,
  };

  it("passes the POSIX names, LC_* included, and nothing else but the runtime's home", () => {
    expect(commandEnvNames({ parent, platform: "linux" })).toEqual([
      "HOME",
      "LC_ALL",
      "LC_TIME",
      "OFS_HOME",
      "PATH",
    ]);
  });

  it("adds the names the machine passes through", () => {
    expect(
      commandEnvNames({
        parent,
        platform: "linux",
        pass: ["NPM_CONFIG_*"],
      }),
    ).toContain("NPM_CONFIG_REGISTRY");
  });

  it("compares names without regard to case on Windows", () => {
    const windows = {
      path: "C:\\Windows",
      SYSTEMROOT: "C:\\Windows",
      "ProgramFiles(x86)": "C:\\Program Files (x86)",
      ANTHROPIC_API_KEY: "secret",
      npm_config_registry: "https://registry.example.invalid",
    };
    expect(
      commandEnvNames({
        parent: windows,
        platform: "win32",
        pass: ["NPM_CONFIG_*"],
      }),
    ).toEqual([
      "npm_config_registry",
      "OFS_HOME",
      "path",
      "ProgramFiles(x86)",
      "SYSTEMROOT",
    ]);
  });

  it("lets what the runtime sets win over both groups", () => {
    const env = buildCommandEnv(
      { parent, platform: "linux", pass: ["NPM_CONFIG_REGISTRY"] },
      { NPM_CONFIG_REGISTRY: "https://registry.example.test", OFS_STAGE: "x" },
    );
    expect(env["NPM_CONFIG_REGISTRY"]).toBe("https://registry.example.test");
    expect(env["OFS_STAGE"]).toBe("x");
    expect(env["ANTHROPIC_API_KEY"]).toBeUndefined();
  });

  it("reserves the home and the stage's limit: a factory's env may not set them", () => {
    expect(RESERVED_ENV_NAMES).toContain("OFS_HOME");
    expect(RESERVED_ENV_NAMES).toContain("OFS_STAGE_TIMEOUT_SECONDS");
    expect(FINALLY_RESERVED_ENV_NAMES).toContain("OFS_HOME");
  });

  it("gives every command the runtime's own home, whatever a factory sets", () => {
    const home = resolve("a-home-of-its-own");
    for (const platform of ["linux", "win32"] as const) {
      const env = buildCommandEnv(
        { parent: { ...parent, OFS_HOME: home }, platform },
        { OFS_HOME: "elsewhere" },
      );
      expect(env["OFS_HOME"]).toBe(home);
    }
    // Windows reads a name in any case: no second spelling is left beside it.
    const folded = buildCommandEnv(
      { parent: { ...parent, OFS_HOME: home }, platform: "win32" },
      { ofs_home: "elsewhere" },
    );
    expect(folded["ofs_home"]).toBeUndefined();
    expect(folded["OFS_HOME"]).toBe(home);
  });

  it("keeps the agent-session marker the runtime itself carries", () => {
    const env = buildCommandEnv({
      parent: { ...parent, OFS_AGENT_SESSION: "1" },
      platform: "linux",
    });
    expect(env["OFS_AGENT_SESSION"]).toBe("1");
  });
});
