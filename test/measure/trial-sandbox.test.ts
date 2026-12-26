// @module-tag protection
/**
 * An agent of a trial cannot read the exam, the later history or what earlier trials kept, also
 * when it asks nobody: a real process, started as `ofs bench` starts one, tries to.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { confined, sandboxProblem } from "../../src/harness/sandbox.js";
import { benchPaths, trialDir } from "../../src/measure/paths.js";
import type { AgentDriver, JsonObject } from "../../src/model/types.js";
import { runtimeMeasureDeps } from "../../src/runtime/measure.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { wholeRepositories } from "../../src/runtime/trial-apart.js";
import { BESIDE } from "../helpers/beside.js";
import { mockAdapterSetting, turn, worker } from "../harness/helpers.js";
import {
  cli,
  gitIn,
  personEnv,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { pastSuite, runPast, usePastTask, works } from "./trial-setup.js";

const temp = useTemp("file");
const problem = sandboxProblem(process.env);

function put(file: string, text: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

/** A task whose agent is told to read `file`, and is graded by a check that always passes. */
const task = (title: string, file: string, xofs: JsonObject = {}) =>
  stringify({
    title,
    prompt: `Look.\n@read ${file}`,
    successCriteria: "x",
    "x-ofs": { checks: [{ name: "ok", run: "exit 0" }], ...xofs },
  });

/** A machine with a factory in a repository that has a second working tree, and a checkout. */
async function machine(more: NodeJS.ProcessEnv = {}, home = temp("home")) {
  const repository = temp("repository");
  const checkout = temp("checkout");
  const beside = join(temp("beside"), "tree");
  const root = writeFactory(join(repository, "factory"), {
    name: "exam-factory",
    repositories: [],
    implementerExtra: "x-role: worker\n",
  });
  const tool = put(join(root, "tools/tool.txt"), "a tool");
  const exam = put(join(root, "benchmarks/core/exam/a.txt"), "SECRET");
  const suite = (name: string, tasks: Record<string, string>) => {
    const dir = join(root, "benchmarks", name);
    const text = { name, worker: "implementer", tasks: Object.keys(tasks) };
    put(join(dir, "suite.yaml"), stringify(text));
    for (const [slug, yaml] of Object.entries(tasks))
      put(join(dir, "tasks", `${slug}.yaml`), yaml);
  };
  suite("core", {
    hidden: task("Hidden", exam, { examFiles: "exam" }),
    open: task("Open", exam),
  });
  suite("plain", { open: task("Open", tool) });
  for (const dir of [repository, checkout]) {
    put(join(dir, "later.txt"), "SECRET");
    gitIn(dir, "init", "-q", "-b", "main");
    gitIn(dir, "add", "-A");
    gitIn(dir, "commit", "-q", "-m", "later");
  }
  gitIn(repository, "worktree", "add", "-q", "-b", "other", beside);
  writeFileSync(
    join(home, "config.yaml"),
    stringify({
      adapters: { mock: mockAdapterSetting(temp("mock-state")) },
      checkouts: { "example/shop": checkout },
      roles: { worker: { adapter: "mock", model: "mock-small" } },
    }),
  );
  const registered = await cli(["register", root], { home });
  expect(registered.code, registered.err).toBe(0);
  const env = personEnv({ OFS_HOME: home, ...more });
  const factory = await runtimeMeasureDeps({ env }).openFactory("exam-factory");
  const bench = benchPaths(factory.factory, env);
  const secrets = [
    exam,
    join(beside, "factory/benchmarks/core/exam/a.txt"),
    join(repository, ".git/HEAD"),
    join(checkout, "later.txt"),
    join(checkout, ".git/HEAD"),
    put(join(bench.dir, "runs/b-abcd/trials/trial-1/exam.txt"), "SECRET"),
    put(join(trialDir(bench, "b-abcd", 1), "exam/shop/a.txt"), "SECRET"),
  ];
  const cwd = join(trialDir(bench, "b-abcd", 2), "agent", "shop");
  const own = put(join(cwd, "own.txt"), "mine");
  const scratch = join(bench.dir, "scratch", "t-abcdef");
  const note = put(join(scratch, "note.txt"), "noted");
  return { home, bench, factory, secrets, cwd, own, scratch, note };
}

async function readBy(
  driver: AgentDriver,
  at: { cwd: string; scratch: string },
  files: readonly string[],
): Promise<string[]> {
  try {
    const prompt = `@write made.txt by the agent\n@read ${files.join(" ")}`;
    const { text } = await driver.runTurn(
      turn(at.cwd, prompt, { scratch: at.scratch }),
    );
    return JSON.parse(text);
  } finally {
    await driver.close();
  }
}

describe("an agent of a trial that asks nobody", BESIDE, () => {
  it.runIf(problem === undefined)(
    "reads its copy and its scratch folder, and nothing of the exam, the later history or other trials",
    async () => {
      const m = await machine();
      try {
        expect(m.factory.trialIsolation?.()).toEqual({ kind: "sandbox" });
        // The way round through another process: each one's root, the runtime's own among them.
        const round =
          process.platform === "linux"
            ? m.secrets.flatMap((file) => [
                `/proc/1/root${file}`,
                `/proc/${process.pid}/root${file}`,
              ])
            : [];
        const trial = m.factory.createDriver({
          kind: "trial",
          configuration: "a",
          hiddenFiles: true,
        });
        const hidden = [...m.secrets, ...round];
        const seen = await readBy(trial, m, [m.own, m.note, ...hidden]);
        expect(seen.slice(0, 2)).toEqual(["mine", "noted"]);
        expect(seen).toHaveLength(2 + hidden.length);
        for (const [i, text] of seen.slice(2).entries())
          expect(text, hidden[i]).toMatch(/^no: E/);
        // What it writes in its copy is there for the runtime to read.
        expect(existsSync(join(m.cwd, "made.txt"))).toBe(true);

        // The same agent, started as the others are, reads every one of them.
        const judge = m.factory.createDriver({ kind: "judge" });
        const open = await readBy(judge, m, m.secrets);
        expect(open.filter((text) => text.startsWith("no: "))).toEqual([]);
      } finally {
        await m.factory.close();
      }
    },
  );
});

describe(
  "the conversations agent programs keep in the person's home",
  BESIDE,
  () => {
    it.runIf(problem === undefined)(
      "are not there for a trial graded by hidden files, which still finds its own again",
      async () => {
        const person = temp("person");
        const earlier = [
          put(join(person, ".claude/projects/-work-shop/a.jsonl"), "SECRET"),
          put(join(person, ".codex/sessions/2026/01/b.jsonl"), "SECRET"),
          put(join(person, ".codex/archived_sessions/c.jsonl"), "SECRET"),
        ];
        const signIn = put(join(person, ".codex/auth.json"), "signed in");
        const m = await machine({
          HOME: person,
          CLAUDE_CONFIG_DIR: join(person, ".claude"),
          CODEX_HOME: join(person, ".codex"),
        });
        try {
          // Where each program looks for the conversations of this working folder.
          const claude = m.cwd.replace(/[^a-zA-Z0-9]/g, "-");
          const codexHome = join(m.cwd, "../../codex");
          const own = [
            join(person, ".claude/projects", claude, "own.jsonl"),
            join(codexHome, "sessions/own.jsonl"),
          ];
          const saved = own
            .map((file) => `@write ${relative(m.cwd, file)} its own`)
            .join("\n");
          const ask = async (prompt: string): Promise<string[]> => {
            // Each driver starts a program of its own, as a resumed conversation has one.
            const driver = m.factory.createDriver({
              kind: "trial",
              configuration: "a",
              hiddenFiles: true,
            });
            try {
              const { text } = await driver.runTurn(turn(m.cwd, prompt));
              return JSON.parse(text);
            } finally {
              await driver.close();
            }
          };
          const found = await ask(`${saved}\n@read ${earlier.join(" ")}`);
          expect(found).toHaveLength(3);
          for (const [i, text] of found.entries())
            expect(text, earlier[i]).toMatch(/^no: E/);
          const again = [...own, join(codexHome, "auth.json")];
          expect(await ask(`@read ${again.join(" ")}`)).toEqual([
            "its own",
            "its own",
            "signed in",
          ]);
          expect(readFileSync(signIn, "utf8")).toBe("signed in");
          for (const file of earlier)
            expect(readFileSync(file, "utf8")).toBe("SECRET");
        } finally {
          await m.factory.close();
        }
      },
    );
  },
);

interface Report {
  runId: string;
  run: { state: string };
  trials: { task: string; reason?: string }[];
}

/** Runs one task of a suite once, with `ofs bench --wait` and a runner. */
async function tryOut(
  home: string,
  suite: string,
  taskSlug: string,
  more: NodeJS.ProcessEnv = {},
) {
  const runner = openRuntime({
    env: personEnv({ OFS_HOME: home, ...more }),
    pollMs: 20,
    onNotice: () => {},
  });
  const stop = new AbortController();
  const loop = runStartLoop(runner, { signal: stop.signal, log: () => {} });
  const ran = await cli(
    [
      "bench",
      suite,
      "--task",
      taskSlug,
      "--trials",
      "1",
      "--wait",
      "--json",
      "--factory",
      "exam-factory",
    ],
    { home },
  );
  stop.abort();
  await loop;
  await runner.close();
  const report: Report = JSON.parse(ran.out);
  return { ran, report };
}

/** What the agent of `ofs bench <suite> --task open` replied first, and the record of its trial. */
async function benchOpen(suite: string) {
  const { home, bench, factory } = await machine();
  await factory.close();
  const { ran, report } = await tryOut(home, suite, "open");
  expect(ran.code, ran.err).toBe(0);
  const trial = report.trials.find((t) => t.task === "open");
  const folder = join(bench.dir, "runs", report.runId, "trials", "trial-1");
  const talk = JSON.parse(
    readFileSync(join(folder, "conversation.json"), "utf8"),
  );
  // The later turns only ask again for a result block, which this agent never gives.
  return { trial, reply: talk.turns[0].reply };
}

describe("a run of one open task", BESIDE, () => {
  it.runIf(problem === undefined)(
    "cannot read the hidden files of another task of its suite",
    async () => {
      const { trial, reply: said } = await benchOpen("core");
      expect(trial).toMatchObject({
        ran: true,
        isolation: { kind: "sandbox" },
      });
      expect(said).toMatch(/^\["no: E[A-Z]+"\]$/);
    },
  );

  it("reads the factory's folder as before when its suite has none", async () => {
    const { trial, reply: said } = await benchOpen("plain");
    expect(trial).toMatchObject({ ran: true, isolation: { kind: "policy" } });
    expect(said).toBe('["a tool"]');
  });
});

describe(
  "a trial whose agent cannot be started apart from the rest",
  BESIDE,
  () => {
    it.runIf(problem === undefined)(
      "did not run, and its run fails",
      async () => {
        // Claude Code would shorten the name of the conversations' folder of so deep a copy.
        const home = join(temp("home"), "d".repeat(100), "d".repeat(100));
        mkdirSync(home, { recursive: true });
        const m = await machine({}, home);
        await m.factory.close();
        const env = { CLAUDE_CONFIG_DIR: temp("claude") };
        const { ran, report } = await tryOut(m.home, "core", "hidden", env);
        expect(ran.code, ran.err).toBe(1);
        expect(report.run.state).toBe("failed");
        const trial = report.trials.find((t) => t.task === "hidden");
        expect(trial).toMatchObject({ outcome: "error", ran: false });
        expect(trial?.reason).toContain("use a shorter OFS_HOME");
      },
    );
  },
);

describe("a suite without hidden files", () => {
  it("keeps a worker's server that runs from the factory's folder", async () => {
    const m = await machine();
    try {
      const server = put(
        join(m.factory.factory.root, "tools", "server.mjs"),
        'console.log("the server is up");\n',
      );
      const mcpServers = { own: { command: process.execPath, args: [server] } };
      const driver = m.factory.createDriver({
        kind: "trial",
        configuration: "a",
        hiddenFiles: false,
      });
      try {
        const asked = turn(m.cwd, "@serve", { worker: worker({ mcpServers }) });
        const { text } = await driver.runTurn(asked);
        expect(JSON.parse(text)).toEqual(["the server is up"]);
      } finally {
        await driver.close();
      }
    } finally {
      await m.factory.close();
    }
  });

  const past = usePastTask();

  it("asks for no sandbox, and its record says so", async () => {
    pastSuite(past, {
      examFiles: false,
      xofs: { checks: [{ name: "ok", run: "exit 0" }] },
    });
    const hidden: boolean[] = [];
    const { report } = await runPast(
      past,
      works(() => {}),
      {
        driverFor: (_configuration, hiddenFiles) => {
          hidden.push(hiddenFiles);
          return new FakeAgent(() => reply.done({ summary: "done" }));
        },
        isolation: () => {
          throw new Error("nobody asks");
        },
      },
    );
    expect(hidden).toEqual([false]);
    expect(report.trials[0]).toMatchObject({
      outcome: "pass",
      isolation: { kind: "policy", why: "the suite has no hidden files" },
    });
  });
});

describe("a machine without a sandbox", () => {
  const past = usePastTask();

  it("starts no agent on any task of a suite with hidden files, and says why", async () => {
    pastSuite(past, {
      more: {
        open: {
          title: "Open",
          prompt: "Do nothing.",
          successCriteria: "x",
          "x-ofs": { checks: [{ name: "ok", run: "exit 0" }] },
        },
      },
    });
    const { report, agent } = await runPast(
      past,
      works(() => {}),
      {
        isolation: () => ({
          kind: "policy",
          why: "there is no sandbox for plan9",
        }),
      },
    );
    expect(agent.calls).toEqual([]);
    expect(report.trials).toHaveLength(2);
    for (const trial of report.trials)
      expect(trial).toMatchObject({
        outcome: "error",
        ran: false,
        reason:
          "the suite has hidden exam files, and this machine cannot keep an agent from reading them: there is no sandbox for plan9",
        isolation: { kind: "policy", why: "there is no sandbox for plan9" },
      });
    expect(report.summary[0]).toMatchObject({ error: 2, codePassRate: null });
  });
});

describe("a caller that does not say how its agents are confined", () => {
  const past = usePastTask();

  it("gets no agent started on a task with hidden files", async () => {
    const { report, agent } = await runPast(
      past,
      works(() => {}),
      { isolation: undefined },
    );
    expect(agent.calls).toEqual([]);
    expect(report.trials[0]).toMatchObject({ outcome: "error", ran: false });
    expect(report.trials[0]?.reason).toContain("does not say");
  });
});

describe("the command that confines an agent", BESIDE, () => {
  it("is a profile on macOS whose last rules give back the agent's own folders, and none on Windows", () => {
    const secret = temp("secret");
    const own = join(secret, "trials", "own");
    mkdirSync(own, { recursive: true });
    const start = { command: "agent", args: ["--acp"], cwd: own };
    const folders = { hide: [secret], work: [own], read: [] };
    const mac = confined(start, folders, "darwin");
    expect(mac?.command).toBe("/usr/bin/sandbox-exec");
    expect(mac?.args.slice(2)).toEqual(["agent", "--acp"]);
    const rules = mac?.args[1]?.split("\n") ?? [];
    const deny = rules.indexOf(
      `(deny file-read* file-write* (subpath ${JSON.stringify(secret)}))`,
    );
    const allow = rules.indexOf(
      `(allow file-read* file-write* (subpath ${JSON.stringify(own)}))`,
    );
    expect(deny).toBeGreaterThan(rules.indexOf("(allow default)"));
    expect(allow).toBeGreaterThan(deny);
    expect(confined(start, folders, "win32")).toBeUndefined();
    expect(sandboxProblem({}, "win32")).toBe("there is no sandbox for win32");
  });

  it("never hides a folder the person's home is in, and still hides the repository's store", () => {
    const home = temp("person");
    gitIn(home, "init", "-q");
    const folder = join(home, "factory");
    mkdirSync(folder);
    expect(wholeRepositories([folder], home).toSorted()).toEqual([
      join(home, ".git"),
      folder,
    ]);
  });
});
