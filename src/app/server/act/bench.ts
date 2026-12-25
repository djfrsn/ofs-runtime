/**
 * Starts, hurries and cancels a benchmark run for the page (`POST /api/act/bench/…`), through the
 * functions `ofs bench` calls, which make the human-only check again. A run costs hours of agent
 * time, so each is a person's alone: a delegate's session and an agent's are refused as they are at
 * a terminal. No trial runs here: the run is written down and waits for the runner.
 */
import type { Acts } from "../../act.js";
import type {
  BenchActed,
  BenchRunBody,
  BenchStartBody,
} from "../../act-bench.js";
import { MeasureError } from "../../../measure/scorers.js";
import { personActor } from "../../../runtime/actor.js";
import type { BenchRunDetail } from "../../../runtime/bench-read.js";
import {
  cancelBenchRun,
  hurryBenchRun,
  queueBenchRun,
} from "../../../runtime/bench-queue.js";
import { HumanOnlyError } from "../../../runtime/human.js";
import { LookupError } from "../../../runtime/records.js";
import {
  FactoryNotRunnableError,
  openRuntime,
  type Runtime,
} from "../../../runtime/runtime.js";
import { ActRefused, pathless, shell } from "./refused.js";

/** `ofs bench` for the run the body asks for. */
function startCommand(body: BenchStartBody): string {
  const words = ["ofs", "bench", body.suite, "--factory", body.factory];
  if (body.name !== undefined) words.push("--name", body.name);
  for (const one of body.configurations ?? [])
    words.push("--configuration", one);
  for (const one of body.tasks ?? []) words.push("--task", one);
  if (body.trials !== undefined) words.push("--trials", String(body.trials));
  if (body.branch !== undefined) words.push("--branch", body.branch);
  if (body.now === true) words.push("--now");
  return shell(words);
}

/** The refusal the page is told, in the runtime's own sentence; anything else names no cause. */
function refusalOf(error: unknown, command: string, home: string): ActRefused {
  if (error instanceof ActRefused) return error;
  const said = error instanceof Error ? pathless(error.message, home) : "";
  if (error instanceof HumanOnlyError)
    return new ActRefused(403, said, command);
  // Either there is no such run, or it is over or being cancelled already.
  if (error instanceof LookupError)
    return new ActRefused(said.startsWith("no ") ? 404 : 409, said, command);
  if (error instanceof MeasureError || error instanceof FactoryNotRunnableError)
    return new ActRefused(422, said, command);
  return new ActRefused(
    500,
    "the benchmark run could not be changed; the command says why in a terminal",
    command,
  );
}

interface Act {
  /** What only a person does: `starts a benchmark run`. */
  does: string;
  command: string;
  run: (runtime: Runtime) => BenchRunDetail | Promise<BenchRunDetail>;
}

async function actAs(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  { does, command, run }: Act,
): Promise<BenchActed> {
  if (acts.kind === "none") throw new ActRefused(403, acts.reason, command);
  if (acts.kind === "delegate")
    throw new ActRefused(
      403,
      `${acts.name} is a delegate, and only a person ${does}`,
      command,
    );
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const { run: after } = await run(runtime);
    return {
      run: { id: after.runId, state: after.status, now: after.now },
      runnerAlive: runtime.machine.runtimeProcess()?.alive ?? false,
    };
  } catch (error) {
    throw refusalOf(error, command, runtime.home);
  } finally {
    await runtime.close();
  }
}

/** The person of the page, as the run's events name them. */
const actorOf = (runtime: Runtime, acts: Acts) =>
  personActor(runtime, {
    channel: "control-room",
    ...(acts.kind === "person" && { name: acts.name }),
  });

export const startBenchFor = (
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: BenchStartBody,
): Promise<BenchActed> => {
  const command = startCommand(body);
  return actAs(env, acts, {
    does: "starts a benchmark run",
    command,
    run: (runtime) => {
      // The factory is named by its id and by nothing else, as every act names one.
      const entry = runtime.factories().find(({ id }) => id === body.factory);
      if (entry === undefined)
        throw new ActRefused(404, "no such factory", command);
      return queueBenchRun(runtime, entry, body, actorOf(runtime, acts));
    },
  });
};

export const hurryBenchFor = (
  env: NodeJS.ProcessEnv,
  acts: Acts,
  { run }: BenchRunBody,
): Promise<BenchActed> =>
  actAs(env, acts, {
    does: "puts a benchmark run first",
    command: shell(["ofs", "bench", "now", run]),
    run: (runtime) => hurryBenchRun(runtime, run, actorOf(runtime, acts)),
  });

export const cancelBenchFor = (
  env: NodeJS.ProcessEnv,
  acts: Acts,
  { run }: BenchRunBody,
): Promise<BenchActed> =>
  actAs(env, acts, {
    does: "cancels a benchmark run",
    command: shell(["ofs", "bench", "cancel", run]),
    run: (runtime) => cancelBenchRun(runtime, run, actorOf(runtime, acts)),
  });
