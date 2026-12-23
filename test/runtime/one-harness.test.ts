/**
 * The invariant: a person who has ONE supported agent set up (Claude Code, Codex or OpenCode)
 * and nothing else can run a factory with every default, and writes nothing but the home's env
 * file to say which (decisions D-one-harness-1, D-harness-detect-1 and -2).
 *
 * The static part is `one-harness-defaults.test.ts`. This is the smoke test: once per built-in
 * harness, the sample factory of the README's quickstart from the request to its end, through
 * the runner, on a `PATH` that holds `node`, `npm`, `git` and `sh` only, without the providers'
 * keys or a GitHub token, with a `fetch` that refuses, and a home whose `.env` holds that
 * agent's lines. The machine config names no harness and maps no role. The scripted fake agent
 * plays every turn and the mock ACP agent stands in where `ofs doctor` opens a session (the
 * config's `adapters` entry is that stand-in), so no model is called.
 *
 * What it cannot show: that the real agent signs in on such a machine or takes its variable as
 * a credential; that the real agent offers the default models; what a process the runtime
 * starts does on the network (only this process's `fetch` is watched).
 */
import {
  accessSync,
  appendFileSync,
  constants,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { builtinAdapters } from "../../src/harness/adapters.js";
import { defaultConfig, writeConfig } from "../../src/registry/config.js";
import { MOCK_AGENT } from "../harness/helpers.js";
import { copyRepo } from "../helpers/repo-template.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  gitIn,
  parseJson,
  taskIdFrom,
  useTemp,
} from "./helpers.js";

const temp = useTemp();

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SAMPLE = join(ROOT, "examples", "sample-factory");
const DEMO_APP = join(ROOT, "examples", "demo-app");

/** The harness of the default machine config. */
const CLAUDE_CODE = "claude-code";

/** Programs a machine with Claude Code only does not have. */
const OTHER_PROGRAMS = ["gh", "codex", "codex-acp", "opencode"];

/**
 * Names removed from the environment of the smoke test: the other providers' keys, the API keys
 * that are not a Claude Code sign-in, and the GitHub tokens. Names only; no value is read.
 */
const OTHER_CREDENTIALS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "OPENAI_API_KEY",
  "OPENROUTER_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GH_TOKEN",
  "GH_ENTERPRISE_TOKEN",
  "GITHUB_TOKEN",
  "GITHUB_ENTERPRISE_TOKEN",
];

/** The full path of a program on this process's `PATH`. */
function onPath(name: string): string {
  for (const dir of (process.env["PATH"] ?? "").split(delimiter)) {
    const candidate = join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // not here
    }
  }
  throw new Error(`the test needs ${name} on PATH`);
}

/**
 * The environment of a machine that has one agent only: a `PATH` of one folder that links to
 * `node`, `npm`, `git` and `sh`, and none of the credentials' names. The agent itself is the mock
 * agent of the machine config (`homeWithOnly`), as the real one would be a program on `PATH`.
 */
function oneAgentEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { PATH: toolsOnly() };
  for (const name of OTHER_CREDENTIALS) env[name] = undefined;
  return env;
}

let tools: string | undefined;

/** The folder of links, made once for this file: a program started from a new path costs the machine an assessment (docs/quality.md). */
function toolsOnly(): string {
  if (tools !== undefined) return tools;
  const bin = mkdtempSync(join(tmpdir(), "ofs-one-harness-bin-"));
  symlinkSync(process.execPath, join(bin, "node"));
  for (const program of ["npm", "git", "sh"])
    symlinkSync(onPath(program), join(bin, program));
  tools = bin;
  return bin;
}

afterAll(() => {
  if (tools !== undefined) rmSync(tools, { recursive: true, force: true });
});

/** An adapter that starts the mock ACP agent in place of an agent's own program. */
function mock(env: Record<string, string>) {
  return {
    command: process.execPath,
    args: [MOCK_AGENT],
    env,
    // What the mock agent offers, where it differs from the real one.
    capabilities: { mcp: { sse: false } },
    sessionMeta: {},
  };
}

/** The one line each agent's person writes in the home's env file. The values are made up. */
const ENV_LINE = {
  "claude-code": "CLAUDE_CODE_OAUTH_TOKEN=made-up-for-the-test",
  codex: 'export CODEX_API_KEY="made-up-for-the-test"',
  // OpenCode is for a model a person serves: the switch, and the model's name.
  opencode: "OFS_USE_OPENCODE=1\nOFS_OPENCODE_MODEL=local/made-up-model",
} satisfies Record<string, string>;

/** The model of each stage of the sample on one agent: the flagship makes the change, a cost-efficient model does the rest. */
const MODELS = {
  "claude-code": ["sonnet", "opus", "sonnet", "sonnet"],
  codex: ["gpt-6.1-terra", "gpt-6.3-astra", "gpt-6.3-astra", "gpt-6.1-terra"],
  opencode: Array.from({ length: 4 }, () => "local/made-up-model"),
} satisfies Record<string, string[]>;

type Agent = keyof typeof ENV_LINE;
const AGENTS: Agent[] = ["claude-code", "codex", "opencode"];

/** The name of the variable in an agent's line. */
function variableOf(agent: Agent): string {
  return /([A-Z_]+)=/.exec(ENV_LINE[agent])?.[1] ?? "";
}

/**
 * A home of a person who has `agents` set up: its `.env` holds one line per agent, and that is
 * all they wrote (`lines` when the file names more agents than the machine has programs for).
 * The machine config names no harness and no role; its `adapters` entries only
 * put the mock ACP agent in the place of each agent's program, so `ofs doctor`'s sign-in check
 * opens a session without the real one.
 */
function homeWith(
  agents: readonly Agent[],
  lines: readonly Agent[] = agents,
): string {
  const home = temp("home");
  const config = defaultConfig();
  config.adapters = Object.fromEntries(
    agents.map((agent) => [agent, mock({ MOCK_STATE_DIR: temp("state") })]),
  );
  writeConfig(config, { OFS_HOME: home });
  expect(readFileSync(join(home, "config.yaml"), "utf8")).not.toMatch(
    /defaultHarness|roles/,
  );
  writeFileSync(
    join(home, ".env"),
    `# what my agents need\n${lines.map((a) => ENV_LINE[a]).join("\n")}\n`,
  );
  return home;
}

/** The demo project of the quickstart as a git repository with one commit and no remote. */
function demoApp(): string {
  const files: Record<string, string> = {};
  for (const name of readdirSync(DEMO_APP))
    files[name] = readFileSync(join(DEMO_APP, name), "utf8");
  return copyRepo(join(temp("repo"), "ofs-demo-app"), files);
}

/** The turns of the sample factory, from the request to the report. */
const SAMPLE_RULES: FakeRule[] = [
  // The foreman reads the request and takes the edge to `plan`.
  { kind: "edge", start: true, reply: reply.edge(1) },
  {
    kind: "stage",
    stage: "plan",
    reply: reply.done({ plan: "Add farewell(name) to greet.js with a test." }),
  },
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done(
      {
        summary: "Added farewell.",
        files: ["farewell.js", "farewell.test.js"],
      },
      {
        files: {
          "farewell.js":
            "export function farewell(name) {\n  return `Goodbye, ${name}!`;\n}\n",
          "farewell.test.js":
            "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { farewell } from './farewell.js';\n\ntest('says goodbye by name', () => {\n  assert.equal(farewell('Ada'), 'Goodbye, Ada!');\n});\n",
        },
      },
    ),
  },
  { kind: "gate", gate: "risky_change", reply: reply.gate(false) },
  {
    kind: "stage",
    stage: "review",
    reply: reply.done({ verdict: "approved" }),
  },
  // The review approved: the second edge of `review` ends the scope.
  { kind: "edge", stage: "review", reply: reply.edge(2) },
  {
    kind: "stage",
    stage: "report",
    reply: reply.done({ report: "farewell(name) added and tested." }),
  },
];

const doctorSchema = z.looseObject({
  ok: z.boolean(),
  sessions: z.array(
    z.looseObject({ adapter: z.string(), ok: z.boolean(), used: z.boolean() }),
  ),
  checks: z.array(
    z.object({ status: z.string(), check: z.string(), detail: z.string() }),
  ),
});

const shownSchema = z.looseObject({ status: z.string() });

/** `ofs doctor` on the machine of `opts`, which has `agents` set up: ready, and nothing it lacks is a failure. */
async function expectReady(
  opts: { home: string; env: NodeJS.ProcessEnv },
  agents: readonly Agent[],
): Promise<void> {
  // Sign-in check included. A session is opened for the agents that are set up and used, and
  // for no other.
  const doctor = await cli(["doctor", "--json"], opts);
  expect(doctor.code, doctor.out + doctor.err).toBe(0);
  const report = parseJson(doctorSchema, doctor.out);
  expect(report.ok).toBe(true);
  expect(report.checks.filter((c) => c.status === "fail")).toEqual([]);
  expect(report.sessions.map((s) => [s.adapter, s.ok, s.used])).toEqual(
    agents.toSorted().map((agent) => [agent, true, true]),
  );
  // It says which agent it chose and which variable said so, by name.
  const [first] = agents;
  expect(report.checks.find((c) => c.check === "config")?.detail).toContain(
    `harness: ${first} (detected: ${first ? variableOf(first) : ""} is set)`,
  );
  expect(doctor.out).not.toContain("made-up-for-the-test");
  // The agents that come as programs and are not installed are said to be missing without
  // failing: no factory uses them. (Claude Code's adapter is part of this package, so it is
  // always found; unused, it is not asked to sign in.)
  for (const other of AGENTS.filter(
    (a) => a !== "claude-code" && !agents.includes(a),
  )) {
    const check = report.checks.find((c) => c.check === `adapter ${other}`);
    expect(check?.status, other).toBe("warn");
    expect(check?.detail, other).toContain(
      "not found on PATH (no registered factory uses it)",
    );
  }
  // Nothing of GitHub is checked for a factory that declares no delivery.
  expect(
    report.checks.filter((c) => /delivery|identity|stacks/.test(c.check)),
  ).toEqual([]);
}

const createdSchema = z.looseObject({
  type: z.string(),
  payload: z.looseObject({
    harness: z
      .object({ type: z.string(), source: z.string(), by: z.string() })
      .optional(),
  }),
});

/**
 * The quickstart on the machine of `home`: register, `ofs doctor`, the request queued, the runner
 * to the gate, the plan approved, the runner to the end. Returns every turn and the task's log.
 */
async function runSample(home: string, agents: readonly Agent[]) {
  const fetched = vi.fn(() => {
    throw new Error("the test refuses every request to the network");
  });
  vi.stubGlobal("fetch", fetched);
  const env = oneAgentEnv();
  for (const program of OTHER_PROGRAMS)
    expect(existsSync(join(env["PATH"] ?? "", program)), program).toBe(false);
  const repo = demoApp();
  const drivers = fakeDrivers(SAMPLE_RULES);
  // The environment an agent's process is started from, by the names it holds.
  const given = new Set<string>();
  const driverFactory: typeof drivers.factory = (ctx) => {
    for (const name of Object.keys(ctx.env ?? {})) given.add(name);
    return drivers.factory(ctx);
  };
  const opts = { home, env, driverFactory };
  const ok = async (args: string[], cwd?: string) => {
    const run = await cli(args, cwd === undefined ? opts : { ...opts, cwd });
    expect(run.code, `${args.join(" ")}\n${run.out}${run.err}`).toBe(0);
    return run.out;
  };

  await ok(["register", SAMPLE, "--checkout", `example/demo-app=${repo}`]);
  await expectReady(opts, agents);
  const request = "Add a function farewell(name) to greet.js, with a test.";
  const task = taskIdFrom(await ok(["run", request, "--detach"], repo));
  await ok(["start", "--drain"]);
  await ok(["answer", gateIdFrom(await ok(["gates"])), "approve", "--no-run"]);
  await ok(["start", "--drain"]);
  expect(
    parseJson(shownSchema, await ok(["show", task, "--json"])).status,
  ).toBe("completed");

  // The result is delivered where the sample factory delivers: commits on the task's branch of
  // the checkout. Nothing was pushed and no pull request was asked for.
  expect(gitIn(repo, "show", `ofs/${task}:farewell.js`)).toContain("Goodbye");
  expect(gitIn(repo, "remote")).toBe("");
  const events = (await ok(["log", task, "--json"]))
    .trim()
    .split("\n")
    .map((line) => parseJson(createdSchema, line));
  const types = events.map((e) => e.type);
  expect(types).toContain("task.completed");
  expect(types).toContain("check.ran");
  expect(types.filter((t) => /^(?:deliver|review\.post)/.test(t))).toEqual([]);
  // No request left this process. What a started program does is not seen here.
  expect(fetched).not.toHaveBeenCalled();
  // No value of the env file is in the log.
  expect(JSON.stringify(events)).not.toContain("made-up-for-the-test");
  // The lines of the env file are in the environment the agents start from, not only in the choice.
  for (const agent of agents) expect(given, agent).toContain(variableOf(agent));
  return {
    calls: drivers.calls(),
    created: events.find((e) => e.type === "task.created")?.payload.harness,
  };
}

/** The harness and model each stage's turns ran on, as `[stage, harness, model]` in the order the stages first ran. */
function ranOn(
  calls: ReturnType<ReturnType<typeof fakeDrivers>["calls"]>,
): Array<[string, string, string]> {
  const seen = new Map<string, [string, string, string]>();
  for (const call of calls) {
    const { stage } = call.meta;
    const { type, model } = call.worker.harness;
    if (call.kind === "stage" && stage !== undefined)
      seen.set(stage, [stage, type, model]);
  }
  return [...seen.values()];
}

describe("a machine with one agent only", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("the built-in harnesses are the three the smoke test runs on", () => {
    expect(Object.keys(builtinAdapters()).toSorted()).toEqual(AGENTS);
  });

  // The folder of links is how the other programs are kept off PATH; Windows has no such links
  // without a privilege, and the static checks and the doctor cases below run there.
  it.skipIf(process.platform === "win32").each(AGENTS)(
    "with %s alone, named by one line of the env file: ofs doctor calls the machine ready, and the sample factory runs from the request to its end",
    async (agent) => {
      const { calls, created } = await runSample(homeWith([agent]), [agent]);
      // Every turn was a turn of the one agent, review included, and every stage had one.
      expect(new Set(calls.map((c) => c.worker.harness.type))).toEqual(
        new Set([agent]),
      );
      const [plan = "", implement = "", review = "", report = ""] =
        MODELS[agent];
      expect(ranOn(calls)).toEqual([
        ["plan", agent, plan],
        ["implement", agent, implement],
        ["review", agent, review],
        ["report", agent, report],
      ]);
      // The task says which harness the machine chose, and which variable said so.
      expect(created).toEqual({
        type: agent,
        source: "detected",
        by: variableOf(agent),
      });
    },
  );

  it.skipIf(process.platform === "win32")(
    "with claude-code and codex set up, the change is made on the first and reviewed on the other",
    async () => {
      const agents: Agent[] = ["claude-code", "codex"];
      const { calls, created } = await runSample(homeWith(agents), agents);
      expect(ranOn(calls)).toEqual([
        ["plan", "claude-code", "sonnet"],
        ["implement", "claude-code", "opus"],
        ["review", "codex", "gpt-6.3-astra"],
        ["report", "claude-code", "sonnet"],
      ]);
      expect(created?.type).toBe("claude-code");
    },
  );

  it.skipIf(process.platform === "win32")(
    "with a key for codex and no codex program, the key chooses nothing: claude-code reviews its own change and ofs doctor says why",
    async () => {
      const home = homeWith(["claude-code"], ["claude-code", "codex"]);
      const { calls } = await runSample(home, ["claude-code"]);
      expect(new Set(calls.map((c) => c.worker.harness.type))).toEqual(
        new Set(["claude-code"]),
      );
      const doctor = await cli(["doctor", "--offline"], {
        home,
        env: oneAgentEnv(),
      });
      expect(doctor.out).toContain(
        "not used, codex: CODEX_API_KEY is set, but codex-acp not found on PATH",
      );
    },
  );

  it("with codex signed in by its own login and no variable, ofs doctor says not ready and names the line of the env file", async () => {
    // Nothing says which agent is set up, so the first of the order is tried: Claude Code,
    // whose adapter is there (it is part of the package) with nobody signed in.
    const home = temp("home");
    const config = defaultConfig();
    config.adapters = {
      [CLAUDE_CODE]: mock({ MOCK_AUTH: "required" }),
      codex: mock({ MOCK_STATE_DIR: temp("state") }),
    };
    writeConfig(config, { OFS_HOME: home });
    const repo = demoApp();
    // No program of another agent on PATH, whatever the machine that runs the test has.
    const opts = { home, env: { PATH: temp("empty") } };
    const registered = await cli(
      ["register", SAMPLE, "--checkout", `example/demo-app=${repo}`],
      opts,
    );
    expect(registered.code, registered.out + registered.err).toBe(0);

    const doctor = await cli(["doctor", "--json"], opts);
    expect(doctor.code).toBe(1);
    const report = parseJson(doctorSchema, doctor.out);
    const failed = report.checks.filter((c) => c.status === "fail");
    expect(failed.map((c) => c.check)).toEqual([`sign-in ${CLAUDE_CODE}`]);
    expect(failed[0]?.detail).toContain(
      `one signed-in agent is enough, and codex is installed here: to use it, write OFS_DEFAULT_HARNESS=codex in ${join(home, ".env")}`,
    );

    // A name that is no agent of this machine is a failure that says which names are.
    writeFileSync(join(home, ".env"), "OFS_DEFAULT_HARNESS=codx\n");
    const typo = await cli(["doctor", "--offline"], opts);
    expect(typo.code).toBe(1);
    expect(typo.out).toContain(
      "harness: codx (OFS_DEFAULT_HARNESS names it): not an adapter of this machine, which has claude-code, codex, opencode",
    );

    // A home an older version registered in names claude-code in its config: the hint says so.
    const older = { ...opts, home: temp("home") };
    writeConfig(config, { OFS_HOME: older.home });
    appendFileSync(
      join(older.home, "config.yaml"),
      "defaultHarness: claude-code\n",
    );
    await cli(
      ["register", SAMPLE, "--checkout", `example/demo-app=${repo}`],
      older,
    );
    expect((await cli(["doctor"], older)).out).toContain(
      "to use it, set `defaultHarness: codex` in the machine config, or remove that line and write OFS_DEFAULT_HARNESS=codex in ",
    );

    // That one line, and the machine is ready.
    writeFileSync(join(home, ".env"), "OFS_DEFAULT_HARNESS=codex\n");
    const after = await cli(["doctor", "--json"], opts);
    expect(after.code, after.out).toBe(0);
    const ready = parseJson(doctorSchema, after.out);
    expect(ready.sessions.map((s) => s.adapter)).toEqual(["codex"]);
    expect(ready.checks.find((c) => c.check === "config")?.detail).toContain(
      "harness: codex (OFS_DEFAULT_HARNESS names it)",
    );
  });
});
