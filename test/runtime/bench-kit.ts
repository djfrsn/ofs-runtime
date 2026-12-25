/**
 * A home with one factory in git whose suite has as many tasks as a test wants, an agent that ends
 * a turn when the test lets it, and a runner the test starts and stops by hand.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import {
  FakeAgent,
  reply,
  scriptTable,
  type FakeReply,
} from "../../src/exec/fake-agent.js";
import type { TurnRequest } from "../../src/model/types.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { findBenchRun } from "../../src/runtime/bench-read.js";
import {
  openRuntime,
  type DriverFactory,
  type Runtime,
} from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import {
  cli,
  closeBeforeRemoval,
  gitIn,
  personEnv,
  sampleRules,
  writeFactory,
} from "./helpers.js";

/** One turn that runs, and how the test ends it. */
interface HeldTurn {
  /** `small/t01` for a trial's, `task/implement` for a real task's. */
  name: string;
  end: (reply?: FakeReply | Error) => void;
}

/** How turns end by themselves: with what the script says, or with `ends`. */
interface Auto {
  on: boolean;
  ends?: FakeReply;
}

export function put(file: string, text: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

const taskNames = (count: number) =>
  Array.from({ length: count }, (_, i) => `t${String(i + 1).padStart(2, "0")}`);

/** Writes suite `core` with `tasks` tasks and one configuration for each model. */
export function writeSuite(
  factory: string,
  { tasks = 20, configurations = ["small", "large"] } = {},
): void {
  const dir = join(factory, "benchmarks", "core");
  const names = taskNames(tasks);
  put(
    join(dir, "suite.yaml"),
    stringify({
      name: "Core",
      worker: "implementer",
      configurations: configurations.map((name) => ({
        name,
        workers: [{ worker: "implementer", model: name }],
      })),
      tasks: names,
    }),
  );
  for (const name of names)
    put(
      join(dir, "tasks", `${name}.yaml`),
      stringify({
        title: name,
        prompt: `Do ${name}.`,
        successCriteria: "done",
        "x-ofs": { checks: [{ name: "ok", run: "exit 0" }] },
      }),
    );
}

export async function benchHome(
  temp: (prefix: string) => string,
  { tasks = 20, configurations = ["small", "large"], places = 4 } = {},
) {
  const home = temp("bench-home");
  const env = personEnv({ OFS_HOME: home });
  const repo = temp("bench-repo");
  const factory = writeFactory(join(repo, "factory"), {
    name: "benched",
    repositories: [],
  });
  writeSuite(factory, { tasks, configurations });
  gitIn(repo, "init", "-q", "-b", "main");
  const commit = (message: string) => {
    gitIn(repo, "add", "-A");
    gitIn(repo, "commit", "-q", "-m", message);
    return gitIn(repo, "rev-parse", "HEAD");
  };
  commit("the factory");
  const { factory: entry } = await registerFactory(factory, { env });
  await updateConfig(env, (config) => {
    config.limits.parallelRuns = places;
  });

  /** Turns that wait for the test, in the order they were asked. */
  const turns: HeldTurn[] = [];
  /** The name of every turn that was ever asked. */
  const asked: string[] = [];
  /** While true, every turn ends by itself. */
  const auto: Auto = { on: false };
  /** Ends every turn that runs now. */
  const endAll = (given?: FakeReply | Error) => {
    for (let turn = turns[0]; turn !== undefined; turn = turns[0])
      turn.end(given);
  };
  const real = scriptTable(sampleRules());

  const done = reply.done({ summary: "done" }, { usage: { costUsd: 0.5 } });
  const answer = async (request: TurnRequest): Promise<FakeReply> => {
    if (request.kind === "judge")
      return { result: { label: "pass", reason: "scripted" } };
    const { stage = "?" } = request.meta;
    const task = /Do (t\d+)\./.exec(request.prompt)?.[1] ?? "?";
    const trial = stage === "benchmark";
    const name = trial
      ? `${request.worker.harness.model}/${task}`
      : `task/${stage}`;
    const ends = trial ? (auto.ends ?? done) : await real(request);
    asked.push(name);
    if (auto.on) return ends;
    return new Promise((resolve, reject) => {
      const end = (given: FakeReply | Error = ends) => {
        turns.splice(turns.indexOf(turn), 1);
        if (given instanceof Error) reject(given);
        else resolve(given);
      };
      const turn: HeldTurn = { name, end };
      turns.push(turn);
    });
  };
  const driverFactory: DriverFactory = ({ sessions }) =>
    new FakeAgent(answer, { sessions });

  const open = (): Runtime => {
    const runtime = openRuntime({
      env,
      driverFactory,
      pollMs: 5,
      onNotice: () => {},
    });
    closeBeforeRemoval(() => runtime.close());
    return runtime;
  };

  /** A runner, as `ofs start` is one: `stop` ends it, and gives what it logged. */
  const start = (options: { drain?: boolean } = {}) => {
    const runtime = open();
    const stop = new AbortController();
    const lines: string[] = [];
    const ended = runStartLoop(runtime, {
      ...options,
      log: (line) => lines.push(line),
      signal: stop.signal,
    });
    closeBeforeRemoval(async () => {
      stop.abort();
      endAll();
      await ended.catch(() => undefined);
    });
    return {
      lines,
      ended,
      /** No new step starts; the test ends the turns that run. */
      stop: async () => {
        stop.abort();
        endAll();
        await ended;
        await runtime.close();
      },
    };
  };

  const run = (args: string[], extra: NodeJS.ProcessEnv = {}) =>
    cli(args, { home, cwd: factory, driverFactory, env: extra });

  return {
    home,
    env,
    repo,
    factory,
    entry,
    commit,
    turns,
    asked,
    endAll,
    auto,
    open,
    start,
    cli: run,
    /** Queues a run with `ofs bench` and gives its id. */
    queue: async (...args: string[]): Promise<string> => {
      const queued = await run(["bench", "core", "--json", ...args]);
      if (queued.code !== 0) throw new Error(queued.err);
      const { runId }: { runId: string } = JSON.parse(queued.out);
      return runId;
    },
    state: (runId: string) => findBenchRun([entry], env, runId).run,
    runFile: (runId: string, file: string) => {
      const path = join(home, "factories", entry.id, "bench/runs", runId, file);
      return existsSync(path) ? path : undefined;
    },
  };
}
