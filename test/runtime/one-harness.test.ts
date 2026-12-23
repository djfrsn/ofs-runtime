/**
 * The invariant: a person who is signed in to ONE supported agent (Claude Code, Codex or
 * OpenCode) and to nothing else can run a factory with every default. No second agent, no other
 * provider's key, no GitHub sign-in and no `gh`.
 *
 * Two parts. The static part reads what ships: the runtime's defaults and every example name the
 * `claude-code` harness or none, with the one benchmark suite that compares agents listed by
 * name. The smoke test runs once per built-in harness. It takes the sample factory of the
 * README's quickstart from the request to its end, through the runner, on a machine made to look
 * like one that has that agent only: a `PATH` that holds `node`, `npm`, `git` and `sh` and
 * nothing else, an environment without the providers' keys and without a GitHub token, and a
 * `fetch` that refuses. The scripted fake agent plays every turn, and the mock ACP agent stands
 * in for the one agent where `ofs doctor` opens a session, so no model is called and nothing is
 * spent.
 *
 * What it cannot show:
 * - that the real agent signs in on such a machine;
 * - that the agent takes the model the sample factory names. The sample says `model: sonnet`,
 *   which is Claude Code's name; the fake agent takes any name, so a Codex or OpenCode run passes
 *   here and would be refused by the real agent until a person changes that one line;
 * - what a process the runtime starts does on the network (only this process's `fetch` is
 *   watched).
 *
 * For Codex and OpenCode the machine config says `defaultHarness: <agent>`: nothing chooses the
 * harness from what is installed, so that line is written by hand today. The last test is that
 * machine before the line is written: `ofs doctor` calls it not ready and says which line.
 */
import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { isMap, isScalar, parseDocument, visit, type Document } from "yaml";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { builtinAdapters, locateAdapter } from "../../src/harness/adapters.js";
import { defaultConfig, writeConfig } from "../../src/registry/config.js";
import { DEFAULT_HARNESS_TYPE } from "../../src/resolve/effective.js";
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

/** The harness a Claude Code sign-in is enough for. */
const CLAUDE_CODE = "claude-code";

/**
 * The files under `examples/` and `factory/` that name a harness, with the harnesses each names.
 * Every other file leaves the choice to the machine (`defaultHarness`, or a role's mapping), which
 * is what lets a person with any one agent run it. A new entry is a decision: the file must be
 * something a person chooses to run with that agent installed, never part of a default path.
 */
const NAMES_A_HARNESS = {
  // A benchmark that compares agents: `ofs bench` reports a configuration whose agent is not
  // installed as not run (docs/measure.md).
  "examples/bench/factory/benchmarks/agents/suite.yaml": ["codex", "opencode"],
  // The reviewer configurations of `ofs bench reviewers`, which names an adapter per entry.
  "examples/bench/reviewers/configs.yaml": ["claude-code"],
  // A shared component as a registry would hold it; `extends-factory` shows how one is used.
  "examples/components/workers/writers/author/agent.md": ["claude-code"],
} satisfies Record<string, readonly string[]>;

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

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/;

/** Every `.yaml`, `.yml` and `.md` file below `dir`, as paths relative to the repository root. */
function shippedFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") found.push(...shippedFiles(path));
    } else if (/\.(?:ya?ml|md)$/.test(entry.name)) found.push(path);
  }
  return found;
}

/** The YAML a shipped file holds: the whole of a YAML file, the frontmatter of a Markdown file. */
function yamlOf(file: string): Document {
  const text = readFileSync(join(ROOT, file), "utf8");
  return parseDocument(
    file.endsWith(".md") ? (FRONTMATTER.exec(text)?.[1] ?? "") : text,
  );
}

/** The text of a scalar node, when the node is one that holds text. */
function textOf(node: unknown): string | undefined {
  const text = z.string().safeParse(isScalar(node) ? node.value : undefined);
  return text.success ? text.data : undefined;
}

/** The harnesses a file names. */
function namedHarnesses(file: string): string[] {
  const types = new Set<string>();
  visit(yamlOf(file), {
    Pair(_, pair) {
      // A worker's or a suite's `harness: { type }`, and the `adapter` of a reviewer
      // configuration or a role mapping.
      const key = textOf(pair.key);
      const type =
        key === "harness" && isMap(pair.value)
          ? textOf(pair.value.get("type", true))
          : key === "adapter"
            ? textOf(pair.value)
            : undefined;
      if (type !== undefined) types.add(type);
    },
  });
  return [...types].toSorted();
}

/** The keys a file uses, anywhere in its YAML. */
function keysOf(file: string): Set<string> {
  const keys = new Set<string>();
  visit(yamlOf(file), {
    Pair(_, pair) {
      const key = textOf(pair.key);
      if (key !== undefined) keys.add(key);
    },
  });
  return keys;
}

describe("the defaults leave the harness to the machine", () => {
  it("the runtime's default harness is claude-code, and a new machine config maps no role and declares no identity", () => {
    expect(DEFAULT_HARNESS_TYPE).toBe(CLAUDE_CODE);
    const config = defaultConfig();
    expect(config.defaultHarness).toBe(CLAUDE_CODE);
    expect(config.roles ?? {}).toEqual({});
    expect(config.identities ?? {}).toEqual({});
    expect(config.adapters ?? {}).toEqual({});
  });

  it("the Claude adapter is started from this package, never looked up on PATH", () => {
    const adapter = builtinAdapters()[CLAUDE_CODE];
    expect(adapter?.command).toBe(process.execPath);
    expect(locateAdapter(adapter!, { PATH: "" })).toEqual({
      found: true,
      what: "adapter entry found",
    });
  });

  it("no file under examples/ and factory/ names a harness, but for the listed ones", () => {
    const named: Record<string, string[]> = {};
    for (const file of [
      ...shippedFiles("examples"),
      ...shippedFiles("factory"),
    ]) {
      const others = namedHarnesses(file);
      if (others.length > 0) named[file] = others;
    }
    expect(named).toEqual(NAMES_A_HARNESS);
  });

  it("the sample factory resolves to claude-code workers and declares no role, delivery, posted review or poll", async () => {
    const resolved = await cli(["resolve", SAMPLE, "--json"], {
      home: temp("home"),
    });
    expect(resolved.code, resolved.out + resolved.err).toBe(0);
    const { factory } = parseJson(
      z.looseObject({
        factory: z.looseObject({
          workers: z.array(
            z.looseObject({
              id: z.string(),
              harness: z.looseObject({ type: z.string() }),
            }),
          ),
        }),
      }),
      resolved.out,
    );
    expect(factory.workers.map((w) => w.id).toSorted()).toEqual([
      "foreman",
      "implementer",
      "reviewer",
    ]);
    for (const worker of factory.workers)
      expect(worker.harness.type, worker.id).toBe(CLAUDE_CODE);
    // Each of these would ask the machine for something a Claude Code sign-in is not: a role
    // mapping in the machine config, `gh` and a GitHub sign-in, or a poll command.
    const needsMore = ["x-role", "role", "deliver", "postReview", "poll"];
    for (const file of shippedFiles("examples/sample-factory")) {
      const keys = keysOf(file);
      for (const key of needsMore)
        expect(keys.has(key), `${file}: ${key}`).toBe(false);
    }
  });
});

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

/**
 * A home whose machine config is the default one, but for two things. `harness` is the default
 * harness, which is what a person with that agent alone writes (for `claude-code` it is the
 * default already). And that adapter starts the mock ACP agent, so `ofs doctor`'s sign-in check
 * opens a session without the real agent.
 */
function homeWithOnly(harness: string): string {
  const home = temp("home");
  const config = defaultConfig();
  config.defaultHarness = harness;
  config.adapters = {
    [harness]: {
      command: process.execPath,
      args: [MOCK_AGENT],
      env: { MOCK_STATE_DIR: temp("state") },
      // What the mock agent offers, where it differs from the real one.
      capabilities: { mcp: { sse: false } },
      sessionMeta: {},
    },
  };
  writeConfig(config, { OFS_HOME: home });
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

const eventSchema = z.looseObject({ type: z.string() });
const shownSchema = z.looseObject({ status: z.string() });

const HARNESSES = Object.keys(builtinAdapters()).toSorted();

describe("a machine with one agent only", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("the built-in harnesses are the three the smoke test runs on", () => {
    expect(HARNESSES).toEqual([CLAUDE_CODE, "codex", "opencode"]);
  });

  // The folder of links is how the other programs are kept off PATH; Windows has no such links
  // without a privilege, and the static checks above run there.
  it.skipIf(process.platform === "win32").each(HARNESSES)(
    "with %s alone and named as the default harness: ofs doctor calls the machine ready, and the sample factory runs from the request to its end",
    async (harness) => {
      const fetched = vi.fn(() => {
        throw new Error("the test refuses every request to the network");
      });
      vi.stubGlobal("fetch", fetched);
      const env = oneAgentEnv();
      const bin = env["PATH"] ?? "";
      for (const program of OTHER_PROGRAMS)
        expect(existsSync(join(bin, program)), program).toBe(false);
      const home = homeWithOnly(harness);
      const repo = demoApp();
      const drivers = fakeDrivers(SAMPLE_RULES);
      const opts = { home, env, driverFactory: drivers.factory };

      // The quickstart: register the sample factory and map its repository to the checkout.
      const registered = await cli(
        ["register", SAMPLE, "--checkout", `example/demo-app=${repo}`],
        opts,
      );
      expect(registered.code, registered.out + registered.err).toBe(0);

      // `ofs doctor`, sign-in check included: ready. The one agent is the only one a session is
      // opened for, and nothing the machine lacks is called a failure.
      const doctor = await cli(["doctor", "--json"], opts);
      expect(doctor.code, doctor.out + doctor.err).toBe(0);
      const report = parseJson(doctorSchema, doctor.out);
      expect(report.ok).toBe(true);
      expect(report.checks.filter((c) => c.status === "fail")).toEqual([]);
      expect(report.sessions).toEqual([
        expect.objectContaining({ adapter: harness, ok: true, used: true }),
      ]);
      // The agents that come as programs and are not installed are said to be missing without
      // failing: no factory uses them. (Claude Code's adapter is part of this package, so it is
      // always found; unused, it is not asked to sign in.)
      for (const other of ["codex", "opencode"].filter((h) => h !== harness)) {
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

      // The request, from inside the checkout, queued for the runner.
      const queued = await cli(
        [
          "run",
          "Add a function farewell(name) to greet.js, with a test.",
          "--detach",
        ],
        { ...opts, cwd: repo },
      );
      expect(queued.code, queued.out + queued.err).toBe(0);
      const task = taskIdFrom(queued.out);

      // The runner takes it to the plan's gate, and a person approves the plan.
      const first = await cli(["start", "--drain"], opts);
      expect(first.code, first.out + first.err).toBe(0);
      const gates = await cli(["gates"], opts);
      expect(gates.code, gates.out + gates.err).toBe(0);
      const answered = await cli(
        ["answer", gateIdFrom(gates.out), "approve", "--no-run"],
        opts,
      );
      expect(answered.code, answered.out + answered.err).toBe(0);

      // The runner again: implement, the check, the review and the report.
      const second = await cli(["start", "--drain"], opts);
      expect(second.code, second.out + second.err).toBe(0);
      const shown = await cli(["show", task, "--json"], opts);
      expect(shown.code, shown.out + shown.err).toBe(0);
      expect(parseJson(shownSchema, shown.out).status).toBe("completed");

      // Every turn was a turn of the one agent, and every stage of the path had one.
      const calls = drivers.calls();
      expect(new Set(calls.map((c) => c.worker.harness.type))).toEqual(
        new Set([harness]),
      );
      expect(
        calls.filter((c) => c.kind === "stage").map((c) => c.meta.stage),
      ).toEqual(["plan", "implement", "review", "report"]);

      // The result is delivered where the sample factory delivers: commits on the task's branch
      // of the checkout. Nothing was pushed and no pull request was asked for.
      expect(
        gitIn(repo, "show", `ofs/${task}:farewell.js`).includes("Goodbye"),
      ).toBe(true);
      expect(gitIn(repo, "remote")).toBe("");
      const log = await cli(["log", task, "--json"], opts);
      expect(log.code, log.err).toBe(0);
      const types = log.out
        .trim()
        .split("\n")
        .map((line) => parseJson(eventSchema, line).type);
      expect(types).toContain("task.completed");
      expect(types).toContain("check.ran");
      expect(types.filter((t) => /^(?:deliver|review\.post)/.test(t))).toEqual(
        [],
      );

      // No request left this process. What a started program does is not seen here.
      expect(fetched).not.toHaveBeenCalled();
    },
  );

  it("with codex alone and no line of config, ofs doctor says not ready and names the line to write", async () => {
    // The default machine config; the mocks only stand in for the two programs: Claude Code's
    // adapter is there (it is part of the package) with nobody signed in, Codex is signed in.
    const home = temp("home");
    const config = defaultConfig();
    const mock = (env: Record<string, string>) => ({
      command: process.execPath,
      args: [MOCK_AGENT],
      env,
      capabilities: { mcp: { sse: false } },
      sessionMeta: {},
    });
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
    expect(report.ok).toBe(false);
    const failed = report.checks.filter((c) => c.status === "fail");
    expect(failed.map((c) => c.check)).toEqual([`sign-in ${CLAUDE_CODE}`]);
    expect(failed[0]?.detail).toContain(
      "one signed-in agent is enough, and codex is installed here",
    );
    expect(failed[0]?.detail).toContain("set `defaultHarness: codex` in ");
    expect(failed[0]?.detail).toContain("(ofs models codex)");
  });
});
