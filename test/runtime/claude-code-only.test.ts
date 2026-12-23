/**
 * The invariant: a person needs a Claude Code sign-in and nothing else to run a factory with
 * every default. No other agent, no other provider's key, no GitHub sign-in and no `gh`.
 *
 * Two parts. The static part reads what ships: the runtime's defaults and every example name
 * only the `claude-code` harness, with the one benchmark suite that compares agents listed by
 * name. The smoke test takes the sample factory of the README's quickstart from the request to
 * its end on a machine made to look like one that has Claude Code only: a `PATH` that holds
 * `node`, `npm`, `git` and `sh` and nothing else, an environment without the other providers'
 * keys and without a GitHub token, and a `fetch` that refuses. The scripted fake agent plays
 * every turn, and the mock ACP agent stands in for the Claude adapter where `ofs doctor` opens a
 * session, so no model is called and nothing is spent.
 *
 * What it cannot show: that the real Claude adapter signs in on such a machine, and what a
 * process the runtime starts does on the network (only this process's `fetch` is watched).
 */
import {
  accessSync,
  constants,
  existsSync,
  readdirSync,
  readFileSync,
  symlinkSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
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
 * The files under `examples/` and `factory/` that may name another harness, with the harnesses
 * each names. A new entry is a decision: the file must be something a person chooses to run with
 * another agent installed, never part of a default path.
 */
const NAMES_ANOTHER_HARNESS = {
  // A benchmark that compares agents: `ofs bench` reports a configuration whose agent is not
  // installed as not run (docs/measure.md).
  "examples/bench/factory/benchmarks/agents/suite.yaml": ["codex", "opencode"],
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

/** The harness types a file names (`harness: { type }`), other than Claude Code's. */
function otherHarnesses(file: string): string[] {
  const types = new Set<string>();
  visit(yamlOf(file), {
    Pair(_, pair) {
      if (textOf(pair.key) !== "harness" || !isMap(pair.value)) return;
      const type = textOf(pair.value.get("type", true));
      if (type !== undefined && type !== CLAUDE_CODE) types.add(type);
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

describe("the defaults name only Claude Code", () => {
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

  it("every file under examples/ and factory/ names the claude-code harness or none, but for the listed ones", () => {
    const named: Record<string, string[]> = {};
    for (const file of [
      ...shippedFiles("examples"),
      ...shippedFiles("factory"),
    ]) {
      const others = otherHarnesses(file);
      if (others.length > 0) named[file] = others;
    }
    expect(named).toEqual(NAMES_ANOTHER_HARNESS);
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
 * The environment of a machine that has Claude Code only: a `PATH` of one folder that links to
 * `node`, `npm`, `git` and `sh`, and none of the other credentials' names.
 */
function claudeCodeOnlyEnv(): NodeJS.ProcessEnv {
  const bin = temp("bin");
  symlinkSync(process.execPath, join(bin, "node"));
  for (const program of ["npm", "git", "sh"])
    symlinkSync(onPath(program), join(bin, program));
  const env: NodeJS.ProcessEnv = { PATH: bin };
  for (const name of OTHER_CREDENTIALS) env[name] = undefined;
  return env;
}

/**
 * A home with the default machine config, but for one thing: the `claude-code` adapter starts the
 * mock ACP agent, so `ofs doctor`'s sign-in check opens a session without the real agent.
 */
function homeWithMockClaude(): string {
  const home = temp("home");
  const config = defaultConfig();
  config.adapters = {
    [CLAUDE_CODE]: {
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

describe("a machine with Claude Code only", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The folder of links is how the other programs are kept off PATH; Windows has no such links
  // without a privilege, and the static checks above run there.
  it.skipIf(process.platform === "win32")(
    "takes the sample factory from the request to its end, and ofs doctor calls it ready",
    async () => {
      const fetched = vi.fn(() => {
        throw new Error("the test refuses every request to the network");
      });
      vi.stubGlobal("fetch", fetched);
      const env = claudeCodeOnlyEnv();
      const bin = env["PATH"] ?? "";
      for (const program of OTHER_PROGRAMS)
        expect(existsSync(join(bin, program)), program).toBe(false);
      const home = homeWithMockClaude();
      const repo = demoApp();
      const drivers = fakeDrivers(SAMPLE_RULES);
      const opts = { home, env, driverFactory: drivers.factory };

      // The quickstart: register the sample factory and map its repository to the checkout.
      const registered = await cli(
        ["register", SAMPLE, "--checkout", `example/demo-app=${repo}`],
        opts,
      );
      expect(registered.code, registered.out + registered.err).toBe(0);

      // `ofs doctor`, sign-in check included: ready, and nothing it lacks is called a failure.
      const doctor = await cli(["doctor", "--json"], opts);
      expect(doctor.code, doctor.out + doctor.err).toBe(0);
      const report = parseJson(doctorSchema, doctor.out);
      expect(report.ok).toBe(true);
      expect(report.checks.filter((c) => c.status === "fail")).toEqual([]);
      expect(report.sessions).toEqual([
        expect.objectContaining({ adapter: CLAUDE_CODE, ok: true, used: true }),
      ]);
      // The other agents are not installed, and that is said without failing: no factory uses them.
      for (const other of ["codex", "opencode"]) {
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

      // The request, from inside the checkout; the task stops at the plan's gate.
      const run = await cli(
        ["run", "Add a function farewell(name) to greet.js, with a test."],
        { ...opts, cwd: repo },
      );
      expect(run.code, run.out + run.err).toBe(0);
      const task = taskIdFrom(run.out);
      expect(run.out).toContain(`task ${task} waits at a gate`);

      // A person approves the plan; implement, the check, the review and the report follow.
      const answered = await cli(
        ["answer", gateIdFrom(run.out), "approve"],
        opts,
      );
      expect(answered.code, answered.out + answered.err).toBe(0);
      expect(answered.out).toContain("check tests: passed");
      expect(answered.out).toContain(`task ${task} completed`);

      // Every turn was a Claude Code turn, and every stage of the path had one.
      const calls = drivers.calls();
      expect(new Set(calls.map((c) => c.worker.harness.type))).toEqual(
        new Set([CLAUDE_CODE]),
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
      expect(types.filter((t) => /^(?:deliver|review\.post)/.test(t))).toEqual(
        [],
      );

      // No request left this process. What a started program does is not seen here.
      expect(fetched).not.toHaveBeenCalled();
    },
  );
});
