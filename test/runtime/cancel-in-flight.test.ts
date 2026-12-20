/**
 * `ofs cancel` from another process stops the work a running `ofs start` has in flight for the
 * task: an agent turn and a check command. The run slot is free as soon as the work has stopped,
 * so a queued task starts; the cancelled task's log says what was stopped and verifies clean; and
 * no agent process outlives the run of the task that started it, a run that stops at a gate
 * included.
 *
 * The agent of a stuck turn is the mock ACP agent as a real process (`@sleep` waits for
 * `session/cancel`, `@hang` ignores it); every other turn is the scripted fake agent. The cancel
 * is made by the `ofs cancel` command on its own runtime handle of the same home, which is what
 * another process is. `ofs start --drain` returns only when nothing runs and nothing is runnable:
 * a test that returns has shown that the stopped work gave its slot back.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import type { AgentDriver, TurnRequest } from "../../src/model/types.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  openRuntime,
  type DriverFactory,
  type Runtime,
} from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { alive, mockAdapter, worker } from "../harness/helpers.js";
import { hangingScript, pidWritten } from "../helpers/pid-file.js";
import {
  cli,
  personEnv,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

/** Something a test waits for to have happened: `see` resolves `seen`. */
class Seen<T> {
  see: (value: T) => void = () => undefined;
  readonly seen = new Promise<T>((resolve) => {
    this.see = resolve;
  });
}

/**
 * Drivers whose turn for a task that asks for "stuck work" is a real agent process that never
 * answers (`how`), and whose turn for "probe work" starts a real agent process and then answers
 * as the script does. `inTurn` resolves with the stuck agent's pid once its turn is asked.
 */
function mockAgentDrivers(stateDir: string, how: "@sleep" | "@hang") {
  const inTurn = new Seen<number>();
  const probes: number[] = [];
  const factory: DriverFactory = (ctx) => {
    const fake = new FakeAgent(scriptTable(sampleRules()), {
      sessions: ctx.sessions,
    });
    const acp = new AcpAgentDriver({
      adapters: { mock: mockAdapter(stateDir) },
      cancelGraceMs: 200,
    });
    const ask = (request: TurnRequest, prompt: string) =>
      acp.runTurn({ ...request, prompt, worker: worker() });
    const pid = async (request: TurnRequest) =>
      Number((await ask(request, "@pid")).text);
    const driver: AgentDriver = {
      async runTurn(request) {
        if (request.prompt.includes("stuck work")) {
          const agent = await pid(request);
          const turn = ask(request, how);
          inTurn.see(agent);
          return turn;
        }
        if (request.prompt.includes("probe work"))
          probes.push(await pid(request));
        return fake.runTurn(request);
      },
      closeTask: (taskId) => acp.closeTask(taskId),
      async close() {
        await acp.close();
        await fake.close();
      },
    };
    return driver;
  };
  return { factory, inTurn: inTurn.seen, probes };
}

/** The fake agent, writing `stuck` into `change.txt` for the task that asks for "stuck work". */
const stuckFileDrivers: DriverFactory = (ctx) =>
  new FakeAgent(
    scriptTable(
      sampleRules([
        {
          kind: "stage",
          stage: "implement",
          reply: (turn) =>
            reply.done(
              { summary: "wrote change.txt" },
              {
                files: {
                  "change.txt": turn.prompt.includes("stuck work")
                    ? "stuck\n"
                    : "ready\n",
                },
              },
            ),
        },
      ]),
    ),
    { sessions: ctx.sessions },
  );

interface Home {
  home: string;
  env: NodeJS.ProcessEnv;
  factory: string;
}

/** A home with the sample factory registered and `parallelRuns` run slots. */
async function homeWith(parallelRuns: number): Promise<Home> {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  const factory = writeFactory(temp("factory"), {
    name: "cancel-factory",
    repositories: [],
  });
  await registerFactory(factory, { env });
  updateConfig(env, (c) => {
    c.limits.parallelRuns = parallelRuns;
  });
  return { home, env, factory };
}

async function queue(set: Home, request: string): Promise<string> {
  const queued = await cli(["run", request, "--detach"], {
    home: set.home,
    cwd: set.factory,
  });
  expect(queued.code, queued.out + queued.err).toBe(0);
  return taskIdFrom(queued.out);
}

/** `ofs cancel` as a person runs it in another terminal: its own runtime on the same home. */
async function cancelFromOutside(set: Home, taskId: string): Promise<void> {
  const cancelled = await cli(["cancel", taskId, "--reason", "superseded"], {
    home: set.home,
    cwd: set.factory,
  });
  expect(cancelled.code, cancelled.out + cancelled.err).toBe(0);
}

function eventsOf(runtime: Runtime, taskId: string): OfsEvent[] {
  const entry = runtime.factories()[0];
  if (!entry) throw new Error("no factory is registered");
  return runtime.store(entry).events(taskId);
}

/** What a cancelled task's log must and must not hold after its work in flight was stopped. */
async function expectStoppedCleanly(
  set: Home,
  runtime: Runtime,
  taskId: string,
  during: string,
): Promise<void> {
  const events = eventsOf(runtime, taskId);
  const types = events.map((e) => e.type);
  const cancelledAt = types.indexOf("task.cancelled");
  expect(cancelledAt).toBeGreaterThan(-1);
  const after = events.slice(cancelledAt + 1);
  // One event says what was stopped and why; nothing is written over the cancel.
  expect(after.map((e) => e.type)).toEqual(["work.stopped", "runner.stopped"]);
  expect(after[0]?.payload).toMatchObject({ during, reason: "cancelled" });
  expect(after[1]?.payload).toMatchObject({ status: "cancelled" });
  for (const type of ["error", "task.failed", "output.rejected", "check.ran"])
    expect(types).not.toContain(type);
  const status = await cli(["show", taskId], { home: set.home });
  expect(status.out).toContain("cancelled");
  const verified = await cli(["verify", taskId], { home: set.home });
  expect(verified.code, verified.out + verified.err).toBe(0);
}

/** Runs `ofs start --drain` on its own runtime; `during` gets the runtime and the log lines so far. */
async function drain(
  set: Home,
  driverFactory: DriverFactory,
  during: (runtime: Runtime, lines: string[]) => Promise<void>,
  after: (runtime: Runtime, lines: string[]) => Promise<void>,
  onLine: (line: string) => void = () => undefined,
): Promise<void> {
  const runtime = openRuntime({ env: set.env, driverFactory, pollMs: 10 });
  const lines: string[] = [];
  try {
    const loop = runStartLoop(runtime, {
      drain: true,
      log: (line) => {
        lines.push(line);
        onLine(line);
      },
    });
    await Promise.race([during(runtime, lines), loop]);
    const result = await loop;
    expect(result.errors, lines.join("\n")).toBe(0);
    await after(runtime, lines);
  } finally {
    await runtime.close();
  }
}

describe("a cancel from another process stops the work in flight", () => {
  it.each(["@sleep", "@hang"] as const)(
    "an agent turn (%s): the agent stops, the slot frees, the queued task runs",
    async (how) => {
      const set = await homeWith(1);
      const drivers = mockAgentDrivers(temp("agent-state"), how);
      const stuck = await queue(set, "stuck work");
      const queued = await queue(set, "queued work");
      let agent = 0;
      await drain(
        set,
        drivers.factory,
        async (_runtime, lines) => {
          agent = await drivers.inTurn;
          expect(alive(agent)).toBe(true);
          // One slot, and the stuck turn holds it.
          expect(lines).not.toContain(
            `running cancel-factory ${queued} (queued)`,
          );
          await cancelFromOutside(set, stuck);
        },
        async (runtime, lines) => {
          expect(lines).toContain(
            `cancel-factory ${stuck} cancelled: superseded`,
          );
          expect(lines).toContain(`running cancel-factory ${queued} (queued)`);
          expect(
            lines.some((l) =>
              l.startsWith(`cancel-factory ${queued} waiting_gate`),
            ),
          ).toBe(true);
          // Stopped by `session/cancel` or killed after the grace time: either way it is gone.
          expect(alive(agent)).toBe(false);
          await expectStoppedCleanly(set, runtime, stuck, "turn");
        },
      );
    },
  );

  it("a check command: its process tree is killed, the slot frees, the queued task runs", async () => {
    const set = await homeWith(1);
    // The check hangs for the task whose agent wrote `stuck` and passes for every other one.
    const { command, pidFile } = hangingScript(
      temp("check"),
      'readFileSync("change.txt", "utf8").includes("stuck")',
    );
    const yaml = join(set.factory, "factory.yaml");
    writeFileSync(
      yaml,
      readFileSync(yaml, "utf8").replace(
        "run: test -f change.txt",
        `run: '${command}'`,
      ),
    );
    const stuck = await queue(set, "stuck work");
    const queued = await queue(set, "queued work");
    let check = 0;
    await drain(
      set,
      stuckFileDrivers,
      async () => {
        check = await pidWritten(pidFile);
        expect(alive(check)).toBe(true);
        await cancelFromOutside(set, stuck);
      },
      async (runtime, lines) => {
        expect(lines).toContain(
          `cancel-factory ${stuck} cancelled: superseded`,
        );
        expect(lines).toContain(`running cancel-factory ${queued} (queued)`);
        expect(alive(check)).toBe(false);
        await expectStoppedCleanly(set, runtime, stuck, "checks");
      },
    );
  });
});

describe("no agent process outlives the run of its task", () => {
  it("the agent of a task that stops at a gate is stopped while another task of the factory still runs", async () => {
    const set = await homeWith(2);
    const drivers = mockAgentDrivers(temp("agent-state"), "@sleep");
    const probe = await queue(set, "probe work");
    const stuck = await queue(set, "stuck work");
    const atGate = new Seen<boolean>();
    await drain(
      set,
      drivers.factory,
      async () => {
        // The other task is in its turn the whole time, so the factory's driver stays open.
        const agent = await drivers.inTurn;
        expect(await atGate.seen).toBe(false);
        expect(alive(agent)).toBe(true);
        await cancelFromOutside(set, stuck);
      },
      async (runtime) => {
        expect(drivers.probes).toHaveLength(1);
        expect(eventsOf(runtime, probe).at(-1)?.type).toBe("runner.stopped");
      },
      (line) => {
        // Said when the run of the task has returned: its agent process must be gone by then.
        if (line.startsWith(`cancel-factory ${probe} waiting_gate`))
          atGate.see(alive(drivers.probes[0] ?? 0));
      },
    );
  });
});
