// @module-tag ordinary
/**
 * `GET /api/task/<id>/elapsed`: where a task's time went, over HTTP, and that `ofs show --times`
 * says the same. What each part of a log counts as is in `test/exec/stretches.test.ts`.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { STRETCH_KINDS } from "../../src/exec/stretches.js";
import { MachineState } from "../../src/runtime/machine.js";
import { ReadHome, readTaskTimes } from "../../src/runtime/read.js";
import { WorkPool } from "../../src/runtime/work-pool.js";
import type { TaskElapsedResponse } from "../../src/ui/server/api/elapsed-types.js";
import {
  at,
  type DoingHome,
  openDoingHome,
  type Script,
  turnAt,
} from "./doing-home.js";
import { http, json } from "./helpers.js";

let dir: string;
let home: DoingHome;

beforeEach(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "ofs-elapsed-")));
  home = await openDoingHome(dir);
});

afterEach(async () => {
  await home?.close();
  rmSync(dir, { recursive: true, force: true });
});

const elapsed = (id: string) =>
  json<TaskElapsedResponse>(home.port, `/api/task/${id}/elapsed`);

/** The read's time of each kind, a stretch without an end counted to the read's moment. */
function kindsOf({ now, visits }: TaskElapsedResponse) {
  const kinds = new Map<string, number>(STRETCH_KINDS.map((kind) => [kind, 0]));
  for (const { kind, start, ms } of visits
    .flatMap(({ attempts }) => attempts)
    .flatMap(({ stretches }) => stretches))
    kinds.set(
      kind,
      (kinds.get(kind) ?? 0) + (ms ?? Date.parse(now) - Date.parse(start)),
    );
  return Object.fromEntries(kinds);
}

/** What `ofs show <task> --times` counts, at the same moment of the clock. */
function shownTimes(id: string) {
  const read = new ReadHome({
    env: { ...process.env, OFS_HOME: home.home },
    now: () => home.clock.now,
  });
  try {
    return readTaskTimes(read, id);
  } finally {
    read.close();
  }
}

async function expectTheSame(id: string): Promise<TaskElapsedResponse> {
  const answer = await elapsed(id);
  const { task } = shownTimes(id);
  expect(answer.ms).toBe(task.wallMs);
  expect(kindsOf(answer)).toEqual(task.kinds);
  return answer;
}

/** The first stage is entered, its agent has had a turn of three minutes, and its checks begin. */
function toTheChecks(task: Script): void {
  task.go(0);
  task.write({ type: "runner.started", payload: { runner: "r" } });
  task.write(
    {
      type: "stage.started",
      payload: {
        visit: 1,
        kind: "leaf",
        mode: "inline",
        headCommit: null,
        baseCommit: null,
      },
    },
    { stage: "implement" },
  );
  task.turn("implement");
  task.go(3);
  task.ended("implement");
  task.step("running", {
    kind: "checks",
    stage: "implement",
    visit: 1,
    attempt: 1,
    requested: [],
    index: 0,
    outputs: {},
  });
}

/** A gate asks at minute 4, is answered at minute 9, and the task ends at minute 10. */
function toTheEnd(task: Script): void {
  task.go(4);
  task.write(
    {
      type: "gate.opened",
      payload: {
        gateId: `g-${task.id}`,
        gate: "ship",
        mode: "completion",
        prompt: "Ship it?",
        expectedOutputs: "yes or no",
        presented: "",
      },
    },
    { stage: "implement" },
  );
  task.go(9);
  task.write({
    type: "gate.answered",
    payload: {
      gateId: `g-${task.id}`,
      gate: "ship",
      by: "human",
      channel: "cli",
    },
  });
  task.go(10);
  task.write({ type: "task.completed", payload: { result: null } });
  task.step("completed", { kind: "done" });
}

describe("where a task's time went", () => {
  it("is said for each visit, attempt and stretch of a finished task, and adds up", async () => {
    const id = await home.task("Finished", (task) => {
      toTheChecks(task);
      toTheEnd(task);
    });
    const answer = await expectTheSame(id);
    expect(answer).toMatchObject({ running: false, startedAt: at(0) });
    expect(answer.ms).toBe(10 * 60_000);
    expect(answer.visits).toHaveLength(1);
    expect(answer.visits[0]).toEqual({
      stage: "implement",
      visit: 1,
      ms: 600_000,
      attempts: [
        {
          attempt: 1,
          ms: 600_000,
          stretches: [
            // The log of this turn has no times of its call: nothing says what was thinking.
            { kind: "agent", group: "work", start: at(0), ms: 180_000 },
            { kind: "setup", group: "setup", start: at(3), ms: 60_000 },
            { kind: "approval", group: "waiting", start: at(4), ms: 300_000 },
            { kind: "setup", group: "setup", start: at(9), ms: 60_000 },
          ],
        },
      ],
    });
  });

  it("ends in the check that runs now, after its wait for the machine", async () => {
    const env = { OFS_HOME: home.home };
    const timing = { pollMs: 5, now: () => home.clock.now };
    const machine = MachineState.open(env, timing);
    const pool = WorkPool.open(env, {
      settings: { units: 1, weights: "declared" },
      timing,
    });
    const all = { kind: "check", key: "k", weight: "all" } as const;
    const id = await home.task("Checking", (task) => {
      toTheChecks(task);
      task.runs();
    });
    const other = await pool.enter({ ...all, label: "another task's check" });
    const last = async () =>
      (await expectTheSame(id)).visits.at(-1)?.attempts.at(-1)?.stretches ?? [];
    let waits = false;
    const check = pool.enter(
      { ...all, label: "check unit-tests", taskId: id },
      { onWait: () => void (waits = true) },
    );
    await expect.poll(() => waits).toBe(true);
    home.clock.now = Date.parse(at(3, 20));
    expect((await last()).at(-1)).toEqual({
      kind: "machine-wait",
      group: "waiting",
      start: at(3),
    });
    other.done();
    const held = await check;
    home.clock.now = Date.parse(at(3, 50));
    expect((await last()).slice(-2)).toEqual([
      { kind: "machine-wait", group: "waiting", start: at(3), ms: 20_000 },
      { kind: "checks", group: "work", start: at(3, 20) },
    ]);
    expect((await elapsed(id)).running).toBe(true);
    held.done();
    pool.close();
    machine.close();
  });

  it("ends in a turn that has a command under way", async () => {
    const id = await home.task("Working", (task) => {
      task.go(20);
      task.write({ type: "runner.started", payload: { runner: "r" } });
      task.step("running", turnAt("implement"));
      task.turn("implement");
      task.runs([
        {
          kind: "execute",
          title: "npm test",
          command: "npm test",
          status: "in_progress",
          startedAt: at(22),
        },
      ]);
      task.go(25);
    });
    const { visits, now } = await expectTheSame(id);
    expect(now).toBe(at(25));
    const [before] = visits;
    expect(before?.stage).toBeUndefined();
    expect(before?.attempts[0]?.stretches.slice(-2)).toEqual([
      { kind: "thinking", group: "work", start: at(20), ms: 120_000 },
      { kind: "commands", group: "work", start: at(22) },
    ]);
  });

  it("is a 404 for a task that is not there and a 400 for what is no id", async () => {
    const status = async (id: string) =>
      (await http(home.port, `/api/task/${id}/elapsed`)).status;
    expect(await status("t-nosuch")).toBe(404);
    expect(await status("No%20Id")).toBe(400);
  });
});
