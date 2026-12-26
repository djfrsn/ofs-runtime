/**
 * What the smoke tests of the one-agent rule share (`one-harness.test.ts`,
 * `one-harness-gaps.test.ts`): a machine made to look like one that has given agents only, and
 * the sample factory run on it from the request to its end.
 */
import { execFile } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, vi } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { defaultConfig, writeConfig } from "../../src/registry/config.js";
import { MOCK_AGENT } from "../harness/helpers.js";
import { copyRepo } from "../helpers/repo-template.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  taskIdFrom,
  useTemp,
} from "./helpers.js";

export const temp = useTemp("file");

/** The `fetch` of a file's tests, which may run beside each other: none of them may call it. */
const fetched = vi.fn(() => {
  throw new Error("the test refuses every request to the network");
});
beforeAll(() => {
  vi.stubGlobal("fetch", fetched);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SAMPLE = join(ROOT, "examples", "sample-factory");
const DEMO_APP = join(ROOT, "examples", "demo-app");

/** The harness of the default machine config. */
export const CLAUDE_CODE = "claude-code";

/** Programs a machine with Claude Code only does not have. */
const OTHER_PROGRAMS = ["gh", "codex", "codex-acp", "opencode", "agy"];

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
export function oneAgentEnv(): NodeJS.ProcessEnv {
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
export function mock(env: Record<string, string>) {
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
  // OpenCode is for a model a person serves: the model's name.
  opencode: "OFS_OPENCODE_MODEL=local/made-up-model",
  // Signed in by its own login, which no variable shows.
  antigravity: "OFS_HARNESSES=antigravity",
} satisfies Record<string, string>;

/** The model of each stage of the sample on one agent: the flagship makes the change, a cost-efficient model does the rest. */
export const MODELS = {
  "claude-code": ["sonnet", "opus", "sonnet", "sonnet"],
  codex: ["gpt-6.1-terra", "gpt-6.3-astra", "gpt-6.3-astra", "gpt-6.1-terra"],
  opencode: Array.from({ length: 4 }, () => "local/made-up-model"),
  antigravity: [
    "gemini-4-hydrogen",
    "gemini-4-carbon",
    "gemini-4-neon",
    "gemini-4-hydrogen",
  ],
} satisfies Record<string, string[]>;

export type Agent = keyof typeof ENV_LINE;
export const AGENTS: Agent[] = [
  "antigravity",
  "claude-code",
  "codex",
  "opencode",
];

/** The name of the variable in an agent's line. */
export function variableOf(agent: Agent): string {
  return /([A-Z_]+)=/.exec(ENV_LINE[agent])?.[1] ?? "";
}

/**
 * A home of a person who has `agents` set up: its `.env` holds one line per agent, and that is
 * all they wrote (`lines` when the file names more agents than the machine has programs for,
 * `file` when it is written out).
 * The machine config names no harness and no role; its `adapters` entries only
 * put the mock ACP agent in the place of each agent's program, so `ofs doctor`'s sign-in check
 * opens a session without the real one.
 */
export function homeWith(
  agents: readonly Agent[],
  lines: readonly Agent[] = agents,
  file = `# what my agents need\n${lines.map((a) => ENV_LINE[a]).join("\n")}\n`,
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
  writeFileSync(join(home, ".env"), file);
  return home;
}

/** The demo project of the quickstart as a git repository with one commit and no remote. */
export function demoApp(): string {
  const files: Record<string, string> = {};
  for (const name of readdirSync(DEMO_APP))
    files[name] = readFileSync(join(DEMO_APP, name), "utf8");
  return copyRepo(join(temp("repo"), "ofs-demo-app"), files);
}

let sample: string | undefined;

/**
 * The sample factory in a small git repository of its own, made once for the file, whose tests only
 * read it. Registered where it is, each command that records the state of the factory's working tree
 * would ask git about the whole of this repository.
 */
export function sampleFactory(): string {
  if (sample !== undefined) return sample;
  const files: Record<string, string> = {};
  for (const name of readdirSync(SAMPLE, { recursive: true, encoding: "utf8" }))
    if (statSync(join(SAMPLE, name)).isFile())
      files[name] = readFileSync(join(SAMPLE, name), "utf8");
  sample = copyRepo(join(temp("sample"), "sample-factory"), files);
  return sample;
}

/** What a git command prints in `dir`; the tests beside this one go on while it runs. */
async function gitSays(dir: string, ...args: string[]): Promise<string> {
  const { stdout } = await promisify(execFile)("git", args, { cwd: dir });
  return stdout.trim();
}

/** The turns of the sample factory, from the request to the report. */
export const SAMPLE_RULES: FakeRule[] = [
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

export const doctorSchema = z.looseObject({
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
  why: string | undefined,
) {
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
    `harness: ${first} (${why ?? `detected: ${first ? variableOf(first) : ""} is set`})`,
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
  return report.checks;
}

const createdSchema = z.looseObject({
  type: z.string(),
  payload: z.looseObject({
    harness: z
      .object({
        type: z.string(),
        source: z.string(),
        by: z.string().optional(),
      })
      .optional(),
  }),
});

/**
 * The quickstart on the machine of `home`: register, `ofs doctor`, the request queued, the runner
 * to the gate, the plan approved, the runner to the end. Returns every turn and the task's log.
 */
export async function runSample(
  home: string,
  agents: readonly Agent[],
  why?: string,
) {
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

  await ok([
    "register",
    sampleFactory(),
    "--checkout",
    `example/demo-app=${repo}`,
  ]);
  const checks = await expectReady(opts, agents, why);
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
  const [written, remotes] = await Promise.all([
    gitSays(repo, "show", `ofs/${task}:farewell.js`),
    gitSays(repo, "remote"),
  ]);
  expect(written).toContain("Goodbye");
  expect(remotes).toBe("");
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
  if (why === undefined)
    for (const agent of agents)
      expect(given, agent).toContain(variableOf(agent));
  return {
    checks,
    given,
    calls: drivers.calls(),
    created: events.find((e) => e.type === "task.created")?.payload.harness,
  };
}

/** The harness and model each stage's turns ran on, as `[stage, harness, model]` in the order the stages first ran. */
export function ranOn(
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
