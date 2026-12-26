// @module-tag ordinary
/**
 * What the control room says of the moment a task is at (`TaskRowView.doing` of `GET /api/tasks`,
 * and `GET /api/task/<id>/now`): each state the runtime records, and no figure where it records
 * none. `doing()` of the home reads both and fails when they differ.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NewEvent } from "../../src/exec/events.js";
import type { Phase } from "../../src/exec/position.js";
import type { JsonObject, ToolCallRecord } from "../../src/model/types.js";
import { WorkPool } from "../../src/runtime/work-pool.js";
import {
  at,
  type DoingHome,
  openDoingHome,
  type Script,
  turnAt,
} from "./doing-home.js";
import type {
  FrameResponse,
  OverviewResponse,
} from "../../src/ui/server/api-types.js";
import { http, json } from "./helpers.js";

let dir: string;
let home: DoingHome;

beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "ofs-doing-")));
  home = await openDoingHome(dir);
});

afterAll(async () => {
  await home?.close();
  rmSync(dir, { recursive: true, force: true });
});

const ran = (what: string, began: string, ended?: string): ToolCallRecord => ({
  kind: "execute",
  title: "Terminal",
  command: what,
  startedAt: began,
  ...(ended !== undefined && { endedAt: ended, status: "completed" }),
});

const checks = (index: number): Phase => ({
  kind: "checks",
  stage: "implement",
  visit: 1,
  attempt: 1,
  requested: [],
  index,
  outputs: {},
});

const risk = (visit: number): NewEvent => ({
  type: "risk.computed",
  payload: {
    visit,
    tier: "medium",
    mechanicalTier: "medium",
    declaredTier: null,
    modelTier: null,
    reasons: [],
  },
  context: { stage: "review" },
});

/** The review of the task asked for changes, with these findings. */
function sentBack(task: Script, findings: JsonObject[]): void {
  task.write(risk(1));
  task.step("running", turnAt("review"));
  task.turn("review");
  task.ended("review", { verdict: "changes_requested", findings });
}

const waits = (stage: string, note: string, run = 1) =>
  ({
    type: "command.retry_scheduled",
    payload: {
      visit: 1,
      run,
      exitCode: 75,
      intervalSeconds: 30,
      dueAt: at(30),
      firstStartedAt: at(1),
      note,
    },
    context: { stage },
  }) as const;

const starts = (stage: string, run = 1) =>
  ({
    type: "command.started",
    payload: {
      visit: 1,
      shell: "sh",
      command: "node step.mjs",
      outputsFile: "out.json",
      run,
    },
    context: { stage },
  }) as const;

const openPool = () =>
  WorkPool.open(
    { OFS_HOME: home.home },
    { settings: { units: 1, weights: "declared" }, timing: { pollMs: 5 } },
  );

describe("an agent has a turn", () => {
  it("says since when, who it is and its newest call", async () => {
    const id = await home.task("Agent", (task) => {
      task.go(0);
      task.step("running", turnAt("implement"));
      task.turn("implement");
      task.runs([
        ran("npm run lint", at(1), at(2)),
        ran("npx vitest run a.test.ts", at(5)),
      ]);
    });
    expect(await home.doing(id)).toEqual({
      kind: "agent",
      since: at(0),
      worker: "implementer",
      adapter: "claude-code",
      model: "claude-opus-5-6",
      call: { kind: "execute", what: "npx vitest run a.test.ts", at: at(5) },
    });
  });

  it("names the call that still runs before a newer one that has ended, and cuts a long one", async () => {
    const id = await home.task("Two calls", (task) => {
      task.step("running", turnAt("implement"));
      task.turn("implement");
      task.runs([
        ran(`npm test -- ${"x".repeat(400)}\nsecond line`, at(1)),
        ran("ls", at(2), at(2, 1)),
      ]);
    });
    const doing = await home.doing(id);
    const call = doing?.kind === "agent" ? doing.call : undefined;
    expect(call).toMatchObject({ at: at(1) });
    expect(call?.what).toMatch(/^npm test -- x+…$/);
    expect(call?.what).toHaveLength(160);
  });

  it("says no call while it made none", async () => {
    const id = await home.task("No call", (task) => {
      task.step("running", turnAt("implement"));
      task.turn("implement");
      task.runs([]);
    });
    expect(await home.doing(id)).not.toHaveProperty("call");
  });

  it("says which failed check it fixes, and which attempt of how many this is", async () => {
    const id = await home.task("Fixes", (task) => {
      task.turn("implement");
      task.ended("implement");
      task.checkRan("unit-tests", true);
      task.checkRan("browser", false);
      task.step("running", turnAt("implement", 2));
      task.turn("implement", 2);
      task.runs([]);
    });
    expect(await home.doing(id)).toMatchObject({
      kind: "agent",
      again: { kind: "check", name: "browser", attempt: 2, of: 3 },
    });
  });

  it("counts the reviews of the change, but not one that the policy skipped", async () => {
    const id = await home.task("Reviews", (task) => {
      task.write(risk(1));
      task.write({
        type: "review.skipped",
        payload: { visit: 1, tier: "low", reason: "low risk" },
        context: { stage: "review" },
      });
      task.write(risk(2));
      task.write(risk(3));
      task.step("running", turnAt("review", 1, 3));
      task.turn("review", 1, 3);
      task.runs([]);
    });
    expect(await home.doing(id)).toMatchObject({
      kind: "agent",
      worker: "reviewer",
      adapter: "codex",
      round: 2,
    });
  });

  it("says how many findings a review sent it back with, and not once they were answered", async () => {
    const id = await home.task("Sent back", (task) => {
      sentBack(task, [
        { blocks: "correctness" },
        { blocks: "criterion" },
        { blocks: "none" },
      ]);
      task.step("running", turnAt("implement", 1, 2));
      task.turn("implement", 1, 2);
      task.runs([]);
    });
    expect(await home.doing(id)).toMatchObject({
      kind: "agent",
      again: { kind: "review", points: 2 },
    });
    const answered = await home.task("Answered", (task) => {
      sentBack(task, [{ blocks: "correctness" }]);
      task.turn("implement", 1, 2);
      task.ended("implement", { summary: "Fixed." });
      task.turn("implement", 1, 3);
      task.runs([]);
    });
    expect(await home.doing(answered)).not.toHaveProperty("again");
  });

  it("gives no number of findings where the review named none", async () => {
    const id = await home.task("Sent back without findings", (task) => {
      sentBack(task, []);
      task.turn("implement", 1, 2);
      task.runs([]);
    });
    const doing = await home.doing(id);
    expect(doing).toHaveProperty("again", { kind: "review" });
  });
});

describe("the checks of a stage", () => {
  it("says which one runs and how many are done, since the first began", async () => {
    const id = await home.task("Checks", (task) => {
      task.go(1);
      task.turn("implement");
      task.ended("implement");
      task.step("running", checks(0));
      task.go(3);
      task.checkRan("unit-tests", true);
      task.step("running", checks(1));
      task.runs();
    });
    expect(await home.doing(id)).toEqual({
      kind: "checks",
      since: at(1),
      name: "lint",
      done: 1,
      of: 3,
    });
  });

  it("says that one waits for the machine, and that an agent's own command is the agent's", async () => {
    const inChecks = await home.task("Waits for the machine", (task) => {
      task.step("running", checks(2));
      task.runs();
    });
    const inTurn = await home.task("Agent's own command", (task) => {
      task.step("running", turnAt("implement"));
      task.turn("implement");
      task.runs([]);
    });
    const pool = openPool();
    const stop = new AbortController();
    const asks = (kind: "check" | "exec", label: string, taskId?: string) =>
      pool.enter(
        {
          kind,
          label,
          key: label,
          weight: 1,
          ...(taskId !== undefined && { taskId }),
        },
        stop.signal,
      );
    const held = await asks("exec", "somebody else");
    const waiting = Promise.allSettled([
      asks("check", "check browser", inChecks),
      asks("exec", "npm test", inTurn),
    ]);
    try {
      await expect
        .poll(() => home.doing(inChecks))
        .toMatchObject({ kind: "machine", next: "browser" });
      expect(await home.doing(inTurn)).toMatchObject({ kind: "agent" });
    } finally {
      stop.abort();
      await waiting;
      held.done({ wallMs: 10, exitCode: 0 });
      pool.close();
    }
  });
});

/** The states a task is counted under on its factory's card. */
async function countedAs(id: string) {
  const { factories } = await json<OverviewResponse>(
    home.port,
    "/api/overview",
  );
  return factories.flatMap(({ listed }) =>
    Object.entries(listed ?? {}).flatMap(([state, ids]) =>
      Array.isArray(ids) && ids.includes(id) ? [state] : [],
    ),
  );
}

const waiting = (request: string, stage: string, note: string, from = 0) =>
  home.task(request, (task) => {
    task.go(from + 2);
    task.write(starts(stage));
    task.go(from + 3);
    task.write(waits(stage, note));
    task.step("waiting_retry", { kind: "command", stage, visit: 1 });
    home.startRunner();
  });

describe("how a command that waits is counted", () => {
  it("is running once a run of any other command lasts", async () => {
    const id = await home.task("Checks early", (task) => {
      task.go(3);
      task.write(waits("wait_for_ci", "the shop is closed"));
      task.go(5);
      task.write(starts("wait_for_ci", 2));
      task.step("running", { kind: "command", stage: "wait_for_ci", visit: 1 });
      task.runs();
      task.go(5, 5);
    });
    expect(await home.doing(id)).toMatchObject({ note: "the shop is closed" });
    expect(await countedAs(id)).toEqual(["retrying"]);
    home.clock.now += 6000;
    expect(await home.doing(id)).toEqual({ kind: "command", since: at(5) });
    expect(await countedAs(id)).toEqual(["running"]);
  });

  it("AC5: is counted as waiting and not as running, and for a merge among those that wait on a person", async () => {
    const queue = await waiting(
      "Queues",
      "land",
      "landing: checks running",
      90,
    );
    expect(await countedAs(queue)).toEqual(["retrying"]);
    const merge = await waiting(
      "Merges",
      "wait_for_ci",
      "waiting: a person must merge https://github.com/example-org/a/pull/7",
      90,
    );
    expect(await countedAs(merge)).toEqual(["waiting"]);
    const { recent } = await json<FrameResponse>(home.port, "/api/frame");
    const said = (id: string) => recent.find((one) => one.id === id)?.waits;
    expect([said(queue), said(merge)]).toEqual(["step", "person"]);
  });
});

describe("a command that waits to be run again", () => {
  it.each([
    [
      "early checks: the required checks of 1f1f have not ended",
      { kind: "pull-checks" },
    ],
    [
      "early checks: a failed job runs again: browser-linux",
      { kind: "pull-checks", again: "browser-linux" },
    ],
    ["landing: checks running", { kind: "pull-checks" }],
    [
      "waiting: a person must merge https://github.com/example-org/a/pull/7",
      { kind: "merge" },
    ],
    [
      "landing: in the merge queue, position 2",
      { kind: "land-wait", note: "in the merge queue, position 2" },
    ],
    ["landing: another change is landing", { kind: "land-wait" }],
    ["the shop is closed", { kind: "command", note: "the shop is closed" }],
  ])("reads %j", async (note, says) => {
    const id = await waiting("Waits", "wait_for_ci", note);
    expect(await home.doing(id)).toEqual({ ...says, since: at(3) });
  });

  it("names the task whose change lands first by its title", async () => {
    const first = await home.task("Count the words of a page", () => {});
    const id = await waiting(
      "Second",
      "land",
      `landing: another change is landing (task ${first})`,
    );
    expect(await home.doing(id)).toEqual({
      kind: "land-wait",
      since: at(3),
      after: expect.stringMatching(/count|words/i),
    });
  });

  it("counts from when it began to wait for that, over the runs that say the same", async () => {
    const id = await home.task("Queue", (task) => {
      task.go(3);
      task.write(waits("land", "landing: in the merge queue, position 3"));
      task.go(5);
      task.write(starts("land", 2));
      task.write(waits("land", "landing: in the merge queue, position 2", 2));
      task.step("waiting_retry", { kind: "command", stage: "land", visit: 1 });
      home.startRunner();
    });
    expect(await home.doing(id)).toEqual({
      kind: "land-wait",
      since: at(3),
      note: "in the merge queue, position 2",
    });
  });

  it("still waits while a run only looks, and lands once the run lasts", async () => {
    const id = await home.task("Lands", (task) => {
      task.go(3);
      task.write(waits("land", "landing: another change is landing"));
      task.go(5);
      task.write(starts("land", 2));
      task.step("running", { kind: "command", stage: "land", visit: 1 });
      task.runs();
      task.go(5, 5);
    });
    expect(await home.doing(id)).toMatchObject({ kind: "land-wait" });
    expect(await countedAs(id)).toEqual(["retrying"]);
    home.clock.now += 6000;
    expect(await home.doing(id)).toEqual({ kind: "landing", since: at(5) });
    expect(await countedAs(id)).toEqual(["running"]);
  });

  it("says that the change is checked on the newest base while its landing holds the machine", async () => {
    const id = await home.task("Checked", (task) => {
      task.write(starts("land"));
      task.step("running", { kind: "command", stage: "land", visit: 1 });
      task.runs();
    });
    const pool = openPool();
    const held = await pool.enter({
      kind: "exec",
      label: "npm run check",
      key: "check",
      weight: 1,
      taskId: id,
    });
    try {
      expect(await home.doing(id)).toMatchObject({
        kind: "landing",
        checking: true,
      });
    } finally {
      held.done({ wallMs: 10, exitCode: 0 });
      pool.close();
    }
  });

  it("says that a change has landed while the task still goes on", async () => {
    const id = await home.task("Landed", (task) => {
      task.write(
        {
          type: "deliver.pull_request",
          payload: {
            visit: 1,
            attempt: 1,
            action: "opened",
            draft: false,
            base: "main",
            head: "ofs/a",
            commit: "1f".repeat(20),
            number: 7,
            url: "https://github.com/example-org/a/pull/7",
          },
        },
        { stage: "implement" },
      );
      task.write(
        {
          type: "output.accepted",
          payload: { visit: 1, attempt: 1, outputs: { result: "merged" } },
        },
        { stage: "land" },
      );
      task.go(8);
      task.step("running", { kind: "edges", from: "land", attempt: 1 });
      task.runs();
    });
    expect(await home.doing(id)).toEqual({ kind: "landed", since: at(8) });
  });
});

it("answers 404 for a task that is not there", async () => {
  const reply = await http(home.port, "/api/task/t-zzzzzz/now");
  expect(reply.status).toBe(404);
});
