/**
 * A home whose agents have usage limits: factories with a fake agent each, an agent that refuses
 * every turn until a time of the test's own clock, and a runner the test starts by hand. Nothing
 * waits for real time: `ofs start --drain` ends when no task may go on yet.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import type { FakeReply } from "../../src/exec/fake-agent.js";
import { HarnessError } from "../../src/harness/errors.js";
import { AgentLimit } from "../../src/model/agent-limit.js";
import type { TurnRequest } from "../../src/model/types.js";
import {
  updateConfig,
  type RegisteredFactory,
} from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  openRuntime,
  type DriverFactory,
  type Runtime,
} from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import {
  cli,
  closeBeforeRemoval,
  personEnv,
  sampleRules,
  writeFactory,
} from "./helpers.js";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
/** 23:00 in Berlin, the evening of the night the tests are about. */
export const EVENING = Date.parse("2026-12-23T22:00:00Z");

/** One turn an agent was asked for, on the clock of the test. */
interface Asked {
  agent: string;
  taskId: string;
  sessionKey: string;
  attempt: number | undefined;
  at: number;
  refused: boolean;
  /** How many other turns ran when it was asked. */
  beside: number;
}

/** Until when an agent refuses its turns, and whether it says so. */
interface Limit {
  until: number;
  says: boolean;
  /** What it fails them with instead, for a failure of another kind. */
  error?: Error;
}

const refusal = (agent: string, { until, says, error }: Limit): Error =>
  error ??
  new HarnessError("usage-limit", agent, "You've hit your weekly limit", {
    limit: new AgentLimit("weekly limit", says ? until : undefined),
  });

/** A factory whose one stage runs a command, so no turn is asked for its tasks. */
function writeCommandFactory(dir: string): string {
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  write(
    "factory.yaml",
    `schemaVersion: "0.2.0"
name: commands
repositories: []
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  start:
    to: land
  stages:
    land:
      worker: foreman
      prompt: The command does the work.
      outputs: What it did.
      x-ofs:
        run:
          shell: sh
          command: "true"
          exitCodes: { 0: success, default: fail }
      to: end
`,
  );
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  return dir;
}

type FactoryName = "limited" | "other-agent" | "commands";

/** The home, its three factories and what a test does with them. */
export async function limitedHome(
  temp: (prefix: string) => string,
  extra: FakeReply = {},
) {
  const home = temp("limit-home");
  const env = personEnv({ OFS_HOME: home });
  const clock = { now: EVENING };
  const limits = new Map<string, Limit>();
  const asked: Asked[] = [];
  let running = 0;
  /** The words of the thought each turn reports at its start; without any it only says that it began. */
  let thinks = "";
  /** Ends the first turn that thinks: the next one was asked. Before that turn there is none. */
  let followed: (() => void) | undefined;
  let holdsFirst = false;
  const rest = scriptTable(sampleRules());

  const answer = async (turn: TurnRequest): Promise<FakeReply> => {
    const agent = turn.worker.harness.type;
    const limit = limits.get(agent);
    const refused = limit !== undefined && clock.now < limit.until;
    const { taskId, sessionKey, meta } = turn;
    const { attempt } = meta;
    const [at, beside] = [clock.now, running];
    asked.push({ agent, taskId, sessionKey, attempt, refused, at, beside });
    running += 1;
    const thoughts = [
      { after: 0, at: new Date(at).toISOString(), text: thinks },
    ];
    turn.onToolCalls?.([], () => ({ output: new Map(), thoughts }));
    followed?.();
    try {
      // Not a time: on a busy machine the runner looks for other work later than any that is chosen.
      if (holdsFirst) {
        holdsFirst = false;
        await new Promise<void>((resolve) => {
          followed = resolve;
        });
      }
      // Long enough for the runner to look for other work meanwhile.
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (refused) throw refusal(agent, limit);
      return { ...(await rest(turn)), ...extra };
    } finally {
      running -= 1;
    }
  };

  const register = async (dir: string) =>
    (await registerFactory(dir, { env })).factory;
  const other = writeFactory(temp("other"), {
    name: "other-agent",
    repositories: [],
  });
  const file = join(other, "factory.yaml");
  const harness = "harness: { type: codex, model: test-model }";
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace("model: test-model", harness),
  );
  const factories = {
    limited: await register(
      writeFactory(temp("limited"), { name: "limited", repositories: [] }),
    ),
    "other-agent": await register(other),
    commands: await register(writeCommandFactory(temp("commands"))),
  } satisfies Record<FactoryName, RegisteredFactory>;

  const driverFactory: DriverFactory = ({ sessions }) =>
    new FakeAgent(answer, { sessions });
  const timing = { pollMs: 2, now: () => clock.now };
  /** A runner's process, as far as a test needs one: its own runtime and its own agents. */
  const open = (): Runtime => {
    const runtime = openRuntime({ env, driverFactory, ...timing });
    closeBeforeRemoval(() => runtime.close());
    return runtime;
  };
  let runtime = open();
  const storeOf = (name: FactoryName = "limited") =>
    runtime.store(factories[name]);

  return {
    clock,
    asked,
    limit: (agent: string, limit: Limit) => limits.set(agent, limit),
    /**
     * From now on each turn reports a thought with these words as it begins, and the first of them
     * runs until another turn is asked beside it: where none ever is, the test runs out of time.
     */
    think: (words: string) => {
      thinks = words;
      holdsFirst = true;
    },
    /** How many tasks run at once on the machine. */
    parallel: (parallelRuns: number) =>
      updateConfig(env, (config) => {
        config.limits.parallelRuns = parallelRuns;
      }),
    storeOf,
    create: async (count: number, name: FactoryName = "limited") => {
      const { executor } = await runtime.prepare(factories[name]);
      return Array.from(
        { length: count },
        (_, n) => executor.createTask(`Change number ${n + 1}.`).id,
      );
    },
    statuses: (ids: readonly string[], name: FactoryName = "limited") =>
      ids.map((id) => storeOf(name).getTask(id)?.status),
    /** Everything a runner does until no task may go on. */
    drain: () => runStartLoop(runtime, { drain: true }),
    /** A runner that goes on until the test ends it: its holds can be read meanwhile. */
    runner: () => {
      const end = new AbortController();
      const ran = runStartLoop(runtime, { signal: end.signal });
      return async () => {
        end.abort();
        await ran;
      };
    },
    restart: async () => {
      await runtime.close();
      runtime = open();
    },
    ofs: (...args: string[]) =>
      cli(args, { home, driverFactory, runtime: timing }),
  };
}
