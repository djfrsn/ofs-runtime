// @module-tag ordinary
/**
 * Why a task does not run now, as `ofs show` says it on the `waiting:` line, read by another
 * process than the runner that knows it (`src/runtime/why-not.ts`, `src/runtime/runner-holds.ts`),
 * and the order a runner starts tasks in.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { RUNTIME_ACTOR } from "../../src/exec/actor.js";
import { reply } from "../../src/exec/fake-agent.js";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { MachineState } from "../../src/runtime/machine.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { RunnerHolds, taskKey } from "../../src/runtime/runner-holds.js";
import { SlotAsker } from "../../src/runtime/slots.js";
import { runStartLoop } from "../../src/runtime/start.js";
import {
  cli,
  closeBeforeRemoval,
  fakeDrivers,
  gateIdFrom,
  makeRepo,
  personEnv,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
  type FactoryFiles,
} from "./helpers.js";
import { tamper } from "./verify-helpers.js";

const temp = useTemp();
const NAME = "still-factory";
const FREE_SLOT = "for a free slot";

/** A home with one factory and one run slot, and what a person and `ofs start` do there. */
async function setup(
  implementerExtra = "",
  repositories: FactoryFiles["repositories"] = [],
) {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  updateConfig(env, (c) => {
    c.limits.parallelRuns = 1;
    c.acknowledgeLocalRunners = true;
  });
  const dir = writeFactory(temp("factory"), {
    name: NAME,
    repositories,
    implementerExtra,
  });
  mkdirSync(join(dir, "runners"));
  writeFileSync(
    join(dir, "runners", "far-away.yaml"),
    "platform:\n  os: macos\n",
  );
  await registerFactory(dir, { env });
  const entry = present(readConfig(env).factories[0], "the factory");
  const { factory: driverFactory } = fakeDrivers();
  const run = (args: string[]) => cli(args, { home, cwd: home, driverFactory });
  return {
    env,
    entry,
    db: join(home, "runtime.db"),
    run,
    queue: async (request = "work") =>
      taskIdFrom(
        (await run(["run", request, "--detach", "--factory", NAME])).out,
      ),
    /** What the `waiting:` line of `ofs show` says; undefined without one. */
    waiting: async (taskId: string) =>
      waitingIn((await run(["show", taskId])).out),
    /** `ofs start` in this process, until the test ends or `stop` is called. */
    start: () => {
      const runtime = openRuntime({ env, driverFactory, pollMs: 10 });
      const controller = new AbortController();
      const lines: string[] = [];
      const loop = runStartLoop(runtime, {
        signal: controller.signal,
        log: (line) => lines.push(line),
      });
      let stopped: Promise<void> | undefined;
      const stop = () => {
        controller.abort();
        stopped ??= loop.then(() => runtime.close());
        return stopped;
      };
      closeBeforeRemoval(stop);
      return { lines, stop };
    },
  };
}

type Home = Awaited<ReturnType<typeof setup>>;

const waitingIn = (shown: string) => /^ {2}waiting: (.*)$/m.exec(shown)?.[1];

/** The machine's database as another process has it open. */
function machineOf({ env }: Pick<Home, "env">): MachineState {
  const machine = MachineState.open(env);
  closeBeforeRemoval(() => machine.close());
  return machine;
}

/** Takes the machine's only slot for a task of another factory. */
const takeSlot = (machine: MachineState) =>
  present(
    machine.tryAcquireSlot({ factoryId: "f-other", taskId: "t-o", limit: 1 }),
    "the slot",
  );

/** The deadline only finds what never comes: a loaded machine is slower than any short one. */
async function until(
  look: () => Promise<boolean>,
  what: string,
): Promise<void> {
  const deadline = Date.now() + 45_000;
  while (!(await look())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** The id of a process that has ended. */
const deadPid = () => spawnSync(process.execPath, ["-e", ""]).pid;

describe("a ready task while every slot is taken (AC1)", () => {
  it("says that it waits for a free slot, and no more once it has one", async () => {
    const s = await setup();
    const slot = takeSlot(machineOf(s));
    const id = await s.queue();
    expect(await s.waiting(id)).toBeUndefined();
    s.start();
    await until(
      async () => (await s.waiting(id)) === FREE_SLOT,
      "the line says it waits for a slot",
    );
    slot.release();
    await until(
      async () => (await s.run(["show", id])).out.includes("waiting_gate"),
      "the task runs to its gate",
    );
    expect(await s.waiting(id)).toBeUndefined();
  });

  it("says so too when `ofs run` is what waits", async () => {
    const s = await setup();
    const slot = takeSlot(machineOf(s));
    const id = await s.queue();
    const resumed = s.run(["resume", id]);
    await until(
      async () => (await s.waiting(id)) === FREE_SLOT,
      "the line says it waits for a slot",
    );
    slot.release();
    expect((await resumed).out).toContain("waits at a gate");
    expect(await s.waiting(id)).toBeUndefined();
  });
});

describe("a factory that cannot be loaded (AC2, AC4)", () => {
  it("is named on the line of its open tasks while the runner lasts, and not after it stopped", async () => {
    const s = await setup("runner: far-away\n");
    const first = await s.queue();
    const second = await s.queue();
    // This machine may not run the factory's workers any more.
    updateConfig(s.env, (c) => {
      c.acknowledgeLocalRunners = false;
    });
    const runner = s.start();
    // The runner tried one of them; the other runs on the same files.
    for (const id of [first, second]) {
      await until(
        async () => (await s.waiting(id)) !== undefined,
        "the line gives a reason",
      );
      const line = await s.waiting(id);
      expect(line).toMatch(/^its factory cannot be loaded: /);
      expect(line).toContain("cannot run on this machine");
      expect(line).toContain("harness/runner-local-only");
      expect(line).toContain("; ofs start looks at it again at ");
    }
    await runner.stop();
    for (const id of [first, second])
      expect(await s.waiting(id)).toBeUndefined();
  });
});

describe("a task whose last run stopped with an error", () => {
  it("says the error and when it is looked at again, while the runner lasts", async () => {
    // The repository has no checkout on this machine, so its workspace cannot be made.
    const s = await setup("", [{ owner: "acme-test", name: "nowhere" }]);
    const id = await s.queue();
    const runner = s.start();
    await until(
      async () => (await s.waiting(id)) !== undefined,
      "the line gives the error",
    );
    expect(await s.waiting(id)).toMatch(
      /^its last run stopped with an error: repository acme-test\/nowhere has no checkout .*; ofs start looks at it again at /,
    );
    await runner.stop();
    expect(await s.waiting(id)).toBeUndefined();
  });
});

/** What a runner wrote about the whole factory. */
const told = ({ entry }: Home) =>
  JSON.stringify({ [entry.id]: { text: "it is set aside" } });

describe("a runner that crashed (AC4)", () => {
  it("leaves no reason behind, of a slot or of a hold, nor to the next runner", async () => {
    const s = await setup();
    const id = await s.queue();
    const machine = machineOf(s);
    // The rows of a runner, which the test lets die without a word.
    present(machine.acquireRuntimeLock().held, "the lock").tellHolds(told(s));
    expect(await s.waiting(id)).toBe("it is set aside");
    takeSlot(machine);
    new SlotAsker(machine).tryAcquire({
      factoryId: s.entry.id,
      taskId: id,
      limit: 1,
    });
    expect(await s.waiting(id)).toBe(FREE_SLOT);
    const pid = deadPid();
    tamper(s.db, [
      `UPDATE waiters SET pid = ${pid}`,
      `UPDATE processes SET pid = ${pid}`,
    ]);
    expect(await s.waiting(id)).toBeUndefined();
    expect(machine.acquireRuntimeLock().held).toBeDefined();
    expect(machine.runtimeProcess()?.alive).toBe(true);
    expect(await s.waiting(id)).toBeUndefined();
  });
});

describe("a runtime.db an older version made", () => {
  it("is given the place for what a runner holds back, and keeps its rows", () => {
    const env = { OFS_HOME: temp("home") };
    const db = new DatabaseSync(join(env.OFS_HOME, "runtime.db"));
    db.exec(`CREATE TABLE processes (name TEXT PRIMARY KEY, owner TEXT NOT NULL,
      pid INTEGER NOT NULL, started_at INTEGER NOT NULL, heartbeat_at INTEGER NOT NULL);
      INSERT INTO processes VALUES ('start', 'old', ${deadPid()}, 1, 1)`);
    db.close();
    const machine = machineOf({ env });
    expect(machine.runtimeProcess()).toMatchObject({ startedAt: 1 });
    present(machine.acquireRuntimeLock().held, "the lock").tellHolds("{}");
    expect(machineOf({ env }).runtimeProcess()?.holds).toBe("{}");
  });
});

describe("a runner that handed over (AC4)", () => {
  it("is not quoted any more, though it still ends its steps", async () => {
    const s = await setup();
    const id = await s.queue();
    const build = { version: "1", store: 1, events: 1, beside: 1 };
    const old = machineOf(s).acquireRuntimeLock({ build }).held;
    present(old, "the lock").tellHolds(told(s));
    expect(await s.waiting(id)).toBe("it is set aside");
    const next = machineOf(s);
    const takeOver = { actor: RUNTIME_ACTOR };
    const { held } = next.acquireRuntimeLock({ build, takeOver });
    expect(next.leaving()).toHaveLength(1);
    expect(await s.waiting(id)).toBeUndefined();
    // What the old one still says is not taken for the new one's.
    present(old, "the lock").tellHolds(told(s));
    expect(await s.waiting(id)).toBeUndefined();
    present(held, "the lock").tellHolds(told(s));
    expect(await s.waiting(id)).toBe("it is set aside");
  });

  it("still holds back what it did once it is the runner again, and says so with its next look", async () => {
    const s = await setup();
    const id = await s.queue();
    const build = { version: "1", store: 1, events: 1, beside: 1 };
    const machine = machineOf(s);
    const lock = present(machine.acquireRuntimeLock({ build }).held, "a lock");
    const holds = new RunnerHolds(lock.tellHolds);
    holds.set(
      taskKey(s.entry.id, id),
      Number.POSITIVE_INFINITY,
      "it is set aside",
    );
    holds.publish();
    expect(await s.waiting(id)).toBe("it is set aside");
    const takeOver = { actor: RUNTIME_ACTOR };
    expect(
      machineOf(s).acquireRuntimeLock({ build, takeOver }).held,
    ).toBeDefined();
    holds.end();
    tamper(s.db, [
      `UPDATE processes SET pid = ${deadPid()}, heartbeat_at = 1 WHERE name = 'start'`,
    ]);
    expect(lock.takeBack(undefined).kind).toBe("again");
    expect(await s.waiting(id)).toBeUndefined();
    holds.publish();
    expect(await s.waiting(id)).toBe("it is set aside");
  });
});

const EXAMPLE = fileURLToPath(
  new URL("../../examples/wait-factory", import.meta.url),
);

/** The wait factory, whose command says what it waits for as a landing does, on a clock of the test. */
async function landing() {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  const dir = join(temp("factory"), "wait-factory");
  cpSync(EXAMPLE, dir, { recursive: true });
  const file = join(dir, "factory.yaml");
  const text = readFileSync(file, "utf8");
  const note = `printf '{"waiting":"landing: checks running"}' > "$OFS_OUTPUTS_FILE"; exit 75`;
  const edited = text.replace("exit 75", note);
  expect(edited).not.toBe(text);
  writeFileSync(file, edited);
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example/demo-app.git",
  );
  const clock = { now: Date.now() };
  const { factory: driverFactory } = fakeDrivers([
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done({ summary: "done" }, { files: { "a.txt": "a\n" } }),
    },
    ...sampleRules(),
  ]);
  const run = (args: string[]) =>
    cli(args, {
      home,
      cwd: repo,
      driverFactory,
      runtime: { now: () => clock.now, pollMs: 2 },
    });
  await run(["register", dir, "--checkout", `example/demo-app=${repo}`]);
  const id = taskIdFrom((await run(["run", "Greet.", "--detach"])).out);
  const started = await run(["start", "--drain"]);
  expect(started.code, started.out + started.err).toBe(0);
  const entry = present(readConfig(env).factories[0], "the factory");
  return { env, entry, id, run, clock };
}

describe("a task with a reason of its own (AC3)", () => {
  it("at a gate is shown as without a runner, whatever a runner holds back", async () => {
    const s = await setup();
    const { out } = await s.run(["run", "work", "--factory", NAME]);
    const id = taskIdFrom(out);
    gateIdFrom(out);
    const before = await s.run(["show", id]);
    expect(waitingIn(before.out)).toBeUndefined();
    const { held } = machineOf(s).acquireRuntimeLock();
    present(held, "the lock").tellHolds(told(s));
    expect((await s.run(["show", id])).out).toBe(before.out);
  });

  it("in a wait for a command or a landing keeps its words, and adds the runner's reason only when that wait is over", async () => {
    const s = await landing();
    const line = async () => waitingIn((await s.run(["show", s.id])).out);
    const before = await s.run(["show", s.id]);
    expect(before.out).toContain("status: waiting_retry");
    expect(waitingIn(before.out)).toBe("landing: checks running");
    expect(before.out).toMatch(/goes on at: /);

    const machine = machineOf(s);
    const slot = { factoryId: s.entry.id, taskId: s.id, limit: 1 };
    takeSlot(machine);
    new SlotAsker(machine).tryAcquire(slot);
    expect((await s.run(["show", s.id])).out).toBe(before.out);

    s.clock.now += 30_000;
    expect(await line()).toBe(`landing: checks running; ${FREE_SLOT}`);
  });
});

describe("the order a runner starts tasks in (AC5)", () => {
  it("is the order they were made in, one slot at a time, without the one at a gate", async () => {
    const s = await setup();
    const { out } = await s.run(["run", "gated", "--factory", NAME]);
    const gated = taskIdFrom(out);
    const ids: string[] = [];
    for (const request of ["one", "two", "three"])
      ids.push(await s.queue(request));
    const started = async () =>
      [
        ...(await s.run(["start", "--drain"])).out.matchAll(
          /running still-factory (t-[a-z0-9]+)/g,
        ),
      ].map((m) => m[1]);
    expect(await started()).toEqual(ids);
    // The answer lets the oldest task go on, before one made after the others.
    await s.run(["answer", gateIdFrom(out), "approve", "--no-run"]);
    const last = await s.queue("last");
    expect(await started()).toEqual([gated, last]);
  });
});
