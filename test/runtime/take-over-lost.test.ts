// @module-tag protection
/**
 * A takeover where one of the two runners is lost, asleep or of another kind: who starts steps then
 * (docs/execution.md, "A runner that takes over"). The runners are real processes
 * (`take-over-kit.ts`); a runner that sleeps is one the system has stopped.
 */
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { lastSteps } from "../../src/runtime/last-steps.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { BESIDE_FORMAT } from "../../src/runtime/runtime-tables.js";
import { thisBuild } from "../../src/runtime/taking-over.js";
import { RUNTIME_ACTOR } from "../../src/exec/actor.js";
import { DEAD_PID } from "../helpers/dead-pid.js";
import { cli, closeBeforeRemoval, personEnv, present } from "./helpers.js";
import {
  atGate,
  count,
  entryOf,
  eventsOf,
  home,
  oldBuild,
  queue,
  ranOnce,
  runner,
  status,
  until,
  useHome,
} from "./take-over-kit.js";

useHome({ parallelRuns: 4 });

/** Soon silent, and heard from often. */
const TIMING = { staleMs: 1500, heartbeatMs: 100 };
const AGAIN =
  /the runner that took over \(pid \d+, version 2\.0\.0\) is gone: this one starts steps again/;
const first = () => runner(entryOf("1.0.0", { timing: TIMING }));
/** It gives the first one long to report: a busy machine may keep that one from it. */
const PATIENT = { staleMs: 1500, heartbeatMs: 5000 };
const second = () =>
  runner(entryOf("2.0.0", { timing: PATIENT }), "--take-over");

/** What the database of the home says, as `sql` asks it. */
function rows(sql: string): unknown[] {
  const db = new DatabaseSync(join(home, "runtime.db"));
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

/** Whether a process holds the right to write to the database of the home. */
function writeLocked(): boolean {
  const db = new DatabaseSync(join(home, "runtime.db"), { timeout: 0 });
  try {
    db.exec("BEGIN IMMEDIATE; ROLLBACK");
    return false;
  } catch (error) {
    if (String(error).includes("database is locked")) return true;
    throw error;
  } finally {
    db.close();
  }
}

/**
 * Stops the process where it is, until the test lets it go on, as a machine that sleeps. Stopped in
 * the middle of a write it would keep every other process from the database: then it goes on, and is
 * stopped again.
 */
async function asleep(pid: number): Promise<() => void> {
  const isSilent = (silent: boolean) =>
    until(() =>
      status(TIMING).runtimeProcess?.silent === silent ? true : undefined,
    );
  for (;;) {
    process.kill(pid, "SIGSTOP");
    await isSilent(true);
    if (!writeLocked()) return () => void process.kill(pid, "SIGCONT");
    process.kill(pid, "SIGCONT");
    await isSilent(false);
  }
}
/** Windows cannot stop a process and let it go on, and knows no signal that asks. */
const onPosix = it.skipIf(process.platform === "win32");

it("the old runner starts steps again when the one that took over is killed, and says so", async () => {
  const long = await queue("long");
  const old = first();
  await long.asked;
  const next = second();
  await old.said(/takes over: no new step starts here/);
  process.kill(next.pid, "SIGKILL");
  await next.exited;
  await old.said(AGAIN);

  // A task that comes now is the old runner's, while its long step goes on.
  const later = await queue("later");
  later.go();
  await old.said(atGate(later));
  ranOnce(await eventsOf(later));
  expect(count(await eventsOf(long), "turn.completed")).toBe(0);
  const said = await cli(["status"], { home });
  expect(said.out).toContain(`runner online (pid ${old.pid}, version 1.0.0`);
  expect(said.out).toMatch(
    new RegExp(
      `it starts steps again since \\S+: the runner that took over from it \\(pid ${next.pid}, version 2\\.0\\.0\\) died`,
    ),
  );
  expect(said.out).not.toContain("handing over");
  const json = await cli(["status", "--json"], { home });
  expect(JSON.parse(json.out)).toMatchObject({
    alive: true,
    pid: old.pid,
    tookBack: { pid: next.pid, version: "2.0.0" },
    handingOver: [],
  });

  long.go();
  await old.said(atGate(long));
  const events = await eventsOf(long);
  ranOnce(events);
  expect(
    events.filter((e) => e.type === "runner.handover").at(-1),
  ).toMatchObject({
    payload: {
      from: { pid: next.pid, version: "2.0.0" },
      to: { pid: old.pid, version: "1.0.0" },
      died: true,
    },
  });
  // It is a runner like any other: it stops when it is asked to, and another can take over from it.
  const third = second();
  expect(await old.exited, old.out).toBe(0);
  // It had no step to end, so it may be gone before the third could say whom it took over from.
  expect(old.out).toContain(
    `another runner (pid ${third.pid}, version 2.0.0) takes over`,
  );
  await third.said(/runner started/);
  const stop = await cli(["stop"], { home });
  expect(stop.code, stop.err).toBe(0);
  expect(await third.exited).toBe(0);
});

it("the old runner goes on when its last step ends before the other counts as gone", async () => {
  const task = await queue("task");
  const old = first();
  await task.asked;
  const next = second();
  await old.said(/takes over/);
  process.kill(next.pid, "SIGKILL");
  await next.exited;
  task.go();
  await old.said(AGAIN);
  await old.said(atGate(task));
  ranOnce(await eventsOf(task));
  expect(old.running).toBe(true);
});

/** Windows gives the id of a process that ended to the next one at once. Both runners are this process. */
it("the old runner still waits when another program gets the id of the one it saw gone", async () => {
  let now = Date.now();
  const runtime = openRuntime({
    env: personEnv({ OFS_HOME: home }),
    pollMs: 1,
    // No heartbeat comes by itself.
    timing: { staleMs: 1500, heartbeatMs: 2 ** 30, now: () => now },
  });
  const { machine } = runtime;
  const build = thisBuild();
  const old = present(machine.acquireRuntimeLock({ build }).held, "the lock");
  const takeOver = { actor: RUNTIME_ACTOR };
  const next = machine.acquireRuntimeLock({ build, takeOver }).held;
  closeBeforeRemoval(async () => {
    next?.release();
    old.release();
    await runtime.close();
  });
  const nextHasId = (pid: number) =>
    rows(`UPDATE processes SET pid = ${pid} WHERE name = 'start'`);
  nextHasId(DEAD_PID);

  const found: string[] = [];
  const last = await lastSteps(runtime, {
    ended: Promise.resolve(),
    quit: new AbortController().signal,
    takeBack: (replaced) => {
      const at = old.takeBack(replaced);
      found.push(at.kind);
      // Another program has the id from now on, and after one more look the heartbeat is old.
      if (found.length === 1) nextHasId(process.pid);
      else now += 2000;
      return at;
    },
  });
  expect(found).toEqual(["dying", "dying", "again"]);
  expect(last).toMatchObject({ kind: "again", pid: process.pid });
});

it("a new build that fails right after it took over leaves the work to the old one", async () => {
  const task = await queue("task");
  const old = first();
  await task.asked;
  const next = runner(
    entryOf("2.0.0", { timing: PATIENT, broken: true }),
    "--take-over",
  );
  expect(await next.exited).not.toBe(0);
  expect(next.out).toContain("this build is broken");
  await old.said(AGAIN);
  task.go();
  await old.said(atGate(task));
  ranOnce(await eventsOf(task));
});

it("a person's ofs stop holds: the old runner does not start again after it", async () => {
  const task = await queue("task");
  const old = first();
  await task.asked;
  const next = second();
  await old.said(/takes over/);
  process.kill(next.pid, "SIGKILL");
  // Asked at once, before the other counts as gone.
  const stopping = cli(["stop"], { home });
  await until(() =>
    rows("SELECT 1 FROM runners WHERE handed_to LIKE '%\"asked\":true%'")[0]
      ? true
      : undefined,
  );
  task.go();
  expect(await old.exited, old.out).toBe(0);
  expect((await stopping).code).toBe(0);
  expect(old.out).not.toMatch(AGAIN);
  expect(count(await eventsOf(task), "check.ran")).toBe(0);
});

onPosix(
  "a new runner that is stopped by Ctrl-C and then killed is not one that died",
  async () => {
    const [held, mine] = [await queue("held"), await queue("mine")];
    const old = first();
    await Promise.all([held.asked, mine.asked]);
    const next = second();
    await old.said(/takes over/);
    const its = await queue("its");
    await its.asked;
    process.kill(next.pid, "SIGINT");
    await next.said(/stopping: waiting for running steps/);
    await until(() =>
      rows(
        "SELECT 1 FROM stop_requests JOIN processes USING (owner) WHERE name = 'start' AND how IS NOT NULL",
      )[0]
        ? true
        : undefined,
    );
    process.kill(next.pid, "SIGKILL");
    await next.exited;
    held.go();
    mine.go();
    expect(await old.exited, old.out).toBe(0);
    expect(old.out).not.toMatch(AGAIN);
  },
);

onPosix(
  "a runner that slept hands over once it reports again, and the steps run once",
  async () => {
    const task = await queue("task");
    const old = first();
    await task.asked;
    const wake = await asleep(old.pid);
    // It waits long for an answer: the test lets the old runner go on while it does.
    const next = runner(
      entryOf("2.0.0", { timing: { staleMs: 1500, heartbeatMs: 30_000 } }),
      "--take-over",
    );
    await next.said(
      /the runner \(pid \d+\) has not reported since \S+, but its process is there: waiting up to 60s/,
    );
    expect(status().runtimeProcess?.pid).toBe(old.pid);
    expect(next.out).not.toContain("runner started");
    wake();
    await next.said(/took over from the runner \(pid \d+, version 1\.0\.0\)/);
    await old.said(/takes over: no new step starts here/);
    task.go();
    expect(await old.exited, old.out).toBe(0);
    await next.said(atGate(task));
    ranOnce(await eventsOf(task));
  },
);

onPosix(
  "a runner that does not answer is neither taken over from nor stopped, and goes on when it wakes",
  async () => {
    const task = await queue("task");
    const old = first();
    await task.asked;
    const wake = await asleep(old.pid);
    const before = rows("SELECT * FROM processes");
    for (const args of [["--take-over"], []]) {
      const next = runner(entryOf("2.0.0", { timing: TIMING }), ...args);
      expect(await next.exited, args.join()).toBe(2);
      expect(next.out).toMatch(
        /the runner \(pid \d+\) has not reported since \S+, but its process is there and does not answer\. Nothing was changed/,
      );
      expect(next.out).not.toContain("runner started");
    }
    const stop = await cli(["stop"], { home, runtime: { timing: TIMING } });
    expect(stop.code).toBe(1);
    expect(stop.out).toContain("waiting up to 0s for it to report");
    expect(stop.err).toContain(
      `the runner (pid ${old.pid}) does not answer: its process is there`,
    );
    expect(rows("SELECT * FROM processes")).toEqual(before);
    expect(rows("SELECT how FROM stop_requests")).toEqual([{ how: null }]);
    wake();
    task.go();
    await old.said(atGate(task));
    ranOnce(await eventsOf(task));
  },
);

it("builds that share the runtime's tables by other rules are refused beside each other", async () => {
  const task = await queue("task");
  const old = runner(oldBuild);
  await task.asked;
  const tables = ["processes", "stop_requests", "runners", "runner_rules"];
  const all = () =>
    tables.map((name) =>
      // The heartbeat goes on.
      rows(`SELECT * FROM ${name}`).map((row) => ({
        ...Object(row),
        heartbeat_at: 0,
      })),
    );
  const before = all();
  const other = entryOf("3.0.0", { build: { beside: BESIDE_FORMAT + 1 } });
  const refused = runner(other, "--take-over");
  expect(await refused.exited).toBe(2);
  expect(refused.out).toBe(
    `error: this build (version 3.0.0) cannot run beside the runner (pid ${old.pid}, version 1.0.0): it shares run slots, the work pool and the tasks by rules ${BESIDE_FORMAT + 1}, and that runner by rules ${BESIDE_FORMAT}. Nothing was changed. Use ofs stop, then ofs start\n`,
  );
  expect(all()).toEqual(before);
  // A runner from before the number wrote none down.
  rows("DELETE FROM runner_rules");
  const none = runner(other, "--take-over");
  expect(await none.exited).toBe(2);
  expect(none.out).toContain("that runner wrote down none. Nothing was");
  // It was asked nothing: it runs the next step too.
  task.go();
  await old.said(atGate(task));
  ranOnce(await eventsOf(task));
});
