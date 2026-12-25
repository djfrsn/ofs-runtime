import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import {
  FakeAgent,
  reply,
  type FakeReply,
  type FakeScript,
} from "../../src/exec/fake-agent.js";
import type { Store } from "../../src/exec/store.js";
import {
  openBenchStore,
  runBenchmark,
  type BenchReport,
  type RunBenchmarkOptions,
} from "../../src/measure/index.js";
import type {
  EffectiveFactory,
  JsonObject,
  TurnRequest,
} from "../../src/model/types.js";
import { useTempHome } from "../exec/helpers.js";
import { ticking } from "./bench-run.js";
import { addSuite, FIXTURE_KEY, loadBenchFactory } from "./helpers.js";

/**
 * A repository whose past holds a task: the starting commit, and after it the finished change. Its
 * test tool is made by the factory's setup, in a folder git ignores, and the task's test is hidden.
 */

/** In the finished change and in the hidden test: no agent may meet either. */
export const LATER = "the-finished-change";
export const HIDDEN = "only-the-exam-knows";

const START = {
  ".gitignore": "tools/\n",
  "value.mjs": "export const value = 1;\n",
  "old.txt": "old\n",
  // The setup: a runner that imports the test it is given, and a file git does not ignore.
  "setup.mjs": [
    'import { mkdirSync, writeFileSync } from "node:fs";',
    'mkdirSync("tools", { recursive: true });',
    "const run = 'await import(\"../\" + process.argv[2]);';",
    'writeFileSync("tools/run.mjs", run);',
    'writeFileSync("setup.log", "made by the setup");',
    "",
  ].join("\n"),
};

/** The exam's files: a test that passes when `value` is 2, and what it reads. */
const EXAM = {
  "test/value.test.mjs": [
    'import { readFileSync } from "node:fs";',
    'import { value } from "../value.mjs";',
    'const wanted = Number(readFileSync(new URL("wanted.txt", import.meta.url), "utf8"));',
    `console.log("${HIDDEN}", value);`,
    "process.exit(value === wanted ? 0 : 1);",
    "",
  ].join("\n"),
  "test/wanted.txt": "2\n",
};

export const FIXED = { "value.mjs": "export const value = 2;\n" };

export function write(dir: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

export function gitIn(dir: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
}

interface PastTask {
  /** The checkout on this machine, whose main holds the finished change. */
  checkout: string;
  /** The factory's own folder, which holds the exam. */
  root: string;
  start: string;
  later: string;
  readonly factory: EffectiveFactory;
  readonly bench: Store;
}

const AUTHOR = ["-c", "user.name=t", "-c", "user.email=t@localhost"];

/** Makes the repository, a factory with a setup, and the suite `past` with the task `value`. */
export function usePastTask(): PastTask {
  useTempHome();
  let made: Pick<PastTask, "factory" | "bench"> | undefined;
  const ready = () => {
    if (made === undefined) throw new Error("no test runs yet");
    return made;
  };
  const state: PastTask = {
    checkout: "",
    root: "",
    start: "",
    later: "",
    get factory() {
      return ready().factory;
    },
    get bench() {
      return ready().bench;
    },
  };
  let holder = "";
  beforeEach(async () => {
    holder = realpathSync.native(mkdtempSync(join(tmpdir(), "ofs-past-")));
    const checkout = join(holder, "checkout");
    const root = join(holder, "factory");
    mkdirSync(checkout);
    gitIn(checkout, "init", "-q", "-b", "main");
    const commit = (text: string): string => {
      gitIn(checkout, "add", "-A");
      gitIn(checkout, ...AUTHOR, "commit", "-q", "-m", text);
      return gitIn(checkout, "rev-parse", "HEAD");
    };
    write(checkout, START);
    const start = commit("start");
    write(checkout, { ...FIXED, "why.txt": `${LATER}\n` });
    const later = commit(LATER);
    gitIn(checkout, "tag", "released");
    gitIn(checkout, "branch", "feature");
    gitIn(checkout, ...AUTHOR, "notes", "add", "-m", LATER, start);
    gitIn(checkout, "remote", "add", "origin", checkout);
    write(join(root, "benchmarks", "past", "exam"), EXAM);
    const factory = await loadBenchFactory();
    factory.loaded = { ...factory.loaded, root };
    if (factory.blueprint === undefined) throw new Error("no blueprint");
    factory.blueprint = {
      ...factory.blueprint,
      ext: {
        "x-ofs": {
          setup: [
            {
              name: "tools",
              shell: "sh",
              cwd: "ofs-bench-fixture",
              command: "node setup.mjs",
            },
          ],
        },
      },
    };
    made = { factory, bench: openBenchStore(factory) };
    Object.assign(state, { checkout, root, start, later });
    pastSuite(state);
  });
  afterEach(() => rmSync(holder, { recursive: true, force: true }));
  return state;
}

export const RUN_EXAM = {
  name: "exam",
  run: "node tools/run.mjs test/value.test.mjs",
};

/** Replaces the suite `past`: its task `value`, with `task` over its `x-ofs`, and more tasks. */
export function pastSuite(
  past: PastTask,
  {
    suite = {},
    xofs = {},
    more = {},
    examFiles = true,
  }: {
    suite?: JsonObject;
    xofs?: JsonObject;
    more?: Record<string, JsonObject>;
    /** Whether `value` has its hidden files. */
    examFiles?: boolean;
  } = {},
): void {
  const hidden: JsonObject = {};
  if (examFiles) hidden["examFiles"] = "exam";
  addSuite(
    past.factory,
    "past",
    { name: "Past", worker: "implementer", ...suite },
    {
      value: {
        title: "Value",
        prompt: "Make the value 2.",
        successCriteria: "It is 2.",
        startingRepoRefs: [`github.com:${FIXTURE_KEY}@${past.start}`],
        "x-ofs": {
          checks: [RUN_EXAM],
          ...hidden,
          ...xofs,
        },
      },
      ...more,
    },
  );
}

/** What a scripted agent does in its copy before it answers. */
type Work = (cwd: string, turn: TurnRequest) => FakeReply | void;

export const works =
  (work: Work): FakeScript =>
  (turn) => {
    const given = work(turn.cwd, turn);
    return given ?? reply.done({ summary: "done" });
  };

/** Runs the suite `past` with a scripted agent; the agents that played it are in `agents`. */
export async function runPast(
  past: PastTask,
  script: FakeScript,
  extra: Partial<RunBenchmarkOptions> = {},
): Promise<{ report: BenchReport; agent: FakeAgent; dir: string }> {
  const agent = new FakeAgent(script, { sessions: past.bench.sessions });
  const { report, files } = await runBenchmark({
    factory: past.factory,
    suite: "past",
    store: past.bench,
    driverFor: () => ({
      runTurn: (turn) => agent.runTurn(turn),
      close: async () => {},
    }),
    checkouts: { [FIXTURE_KEY]: past.checkout },
    now: ticking(),
    // The scripted agent reads nothing by itself: what it may reach is in `trial-sandbox.test.ts`.
    isolation: () => ({ kind: "sandbox" }),
    ...extra,
  });
  return {
    report,
    agent,
    dir: files === undefined ? "" : dirname(files.json),
  };
}

export const read = (...path: string[]): string =>
  readFileSync(join(...path), "utf8");
