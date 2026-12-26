/**
 * A home with one factory in git whose suite has as many tasks as a test wants, an agent that ends
 * a turn when the test lets it, and a runner the test starts and stops by hand.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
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
import { RUNTIME_ACTOR } from "../../src/exec/actor.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { passChecks, writeSuite } from "./bench-suite-kit.js";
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
  /** What the judge meets in place of a verdict. */
  judgeMeets?: Error;
}

interface RunnerOptions {
  drain?: boolean;
  /** Takes over from the runner that is alive. */
  takeOver?: boolean;
}

/** A runner, as `ofs start` is one: `stop` ends it, and `lines` is what it logged. */
function startRunner(
  runtime: Runtime,
  { drain, takeOver, endAll }: RunnerOptions & { endAll: () => void },
) {
  const stop = new AbortController();
  const lines: string[] = [];
  const ended = runStartLoop(runtime, {
    ...(drain !== undefined && { drain }),
    ...(takeOver === true && { takeOver: { actor: RUNTIME_ACTOR } }),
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
}

export async function benchHome(
  temp: (prefix: string) => string,
  {
    places = 4,
    checked = true,
    ...suite
  }: Parameters<typeof writeSuite>[1] & {
    places?: number;
    /** Whether the tasks have passed every check, which a comparison asks for. */
    checked?: boolean;
  } = {},
) {
  const home = temp("bench-home");
  const env = personEnv({ OFS_HOME: home });
  const repo = temp("bench-repo");
  const factory = writeFactory(join(repo, "factory"), {
    name: "benched",
    repositories: [],
  });
  writeSuite(factory, suite);
  gitIn(repo, "init", "-q", "-b", "main");
  const commit = (message: string) => {
    gitIn(repo, "add", "-A");
    gitIn(repo, "commit", "-q", "-m", message);
    return gitIn(repo, "rev-parse", "HEAD");
  };
  commit("the factory");
  const { factory: entry } = await registerFactory(factory, { env });
  // Only a suite of twenty can be compared.
  if (checked && (suite.tasks ?? 20) >= 20) await passChecks(entry, env);
  await updateConfig(env, (config) => {
    config.limits.parallelRuns = places;
  });

  /** Turns that wait for the test, in the order they were asked. */
  const turns: HeldTurn[] = [];
  /** The name of every turn that was ever asked. */
  const asked: string[] = [];
  /** The trial's task of every turn the judge was asked for. */
  const judged: string[] = [];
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
    if (request.kind === "judge") {
      judged.push(request.taskId);
      if (auto.judgeMeets !== undefined) throw auto.judgeMeets;
      return { result: { label: "pass", reason: "scripted" } };
    }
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

  const start = ({
    runtime = open(),
    ...options
  }: RunnerOptions & { runtime?: Runtime } = {}) =>
    startRunner(runtime, { ...options, endAll });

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
    judged,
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
