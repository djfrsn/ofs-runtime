// @module-tag ordinary
/**
 * What the control room says of a task nobody works on, or that ended (`TaskRowView.doing`): what
 * holds it up or ended it, and nothing the runtime does not record. The rest: `doing.test.ts`.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  FrameResponse,
  OverviewResponse,
  TaskResponse,
} from "../../src/ui/server/api-types.js";
import {
  at,
  type DoingHome,
  openDoingHome,
  type Script,
  turnAt,
} from "./doing-home.js";
import { json } from "./helpers.js";

let dir: string;
let home: DoingHome;

beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "ofs-doing-rest-")));
  home = await openDoingHome(dir);
});

afterAll(async () => {
  await home?.close();
  rmSync(dir, { recursive: true, force: true });
});

const cancel = (task: Script) =>
  task.write({
    type: "task.cancelled",
    payload: {
      reason: "Replaced by a smaller task",
      by: "human",
      channel: "cli",
      actor: { kind: "person", name: "sam", via: "cli" },
    },
  });

const underWayAt910 = (task: Script) => {
  task.go(910);
  task.write({ type: "runner.started", payload: { runner: "r.1" } });
  task.step("running", turnAt("implement"));
};

const taken = (task: Script, minutes: number) => {
  task.go(minutes);
  task.write({ type: "runner.started", payload: { runner: "r.1" } });
};
const retried = (task: Script, minutes: number) => {
  task.go(minutes);
  task.write({
    type: "task.retried",
    payload: {
      by: "human",
      channel: "cli",
      previousFailure: "",
      position: { stack: [], phase: turnAt("implement") },
    },
  });
};

describe("a task nobody works on", () => {
  it("says which usage limit its agent is at, and until when only where that is known", async () => {
    const limited = (resetsAt?: string) =>
      home.task("Limited", (task) => {
        task.go(4);
        task.write(
          {
            type: "turn.limited",
            payload: {
              kind: "stage",
              sessionKey: "s",
              harness: "claude-code",
              agent: "claude-code",
              what: "weekly limit",
              dueAt: at(90),
              refused: true,
              ...(resetsAt !== undefined && { resetsAt }),
            },
          },
          { stage: "implement" },
        );
        task.step("waiting_retry", turnAt("implement"));
        home.startRunner();
      });
    const known = {
      kind: "limit",
      since: at(4),
      adapter: "claude-code",
      what: "weekly limit",
    };
    expect(await home.doing(await limited(at(90)))).toEqual({
      ...known,
      resetsAt: at(90),
    });
    expect(await home.doing(await limited())).toEqual(known);
  });

  it("asks the first line of the open gate's question", async () => {
    const id = await home.task("Gate", (task) => {
      task.go(6);
      task.write(
        {
          type: "gate.opened",
          payload: {
            gateId: "g-made-up",
            gate: "ship",
            mode: "completion",
            prompt: "Ship without the Windows check?\n\nIt takes an hour.",
            expectedOutputs: "",
            presented: "",
          },
        },
        { stage: "implement" },
      );
      task.step("waiting_gate", {
        kind: "wait",
        gateId: "g-made-up",
        stage: "implement",
        gate: "ship",
        visit: 1,
        mode: "completion",
        attempt: 1,
        index: 0,
        requested: [],
        skip: [],
      });
    });
    expect(await home.doing(id)).toEqual({
      kind: "gate",
      since: at(6),
      question: "Ship without the Windows check?",
    });
  });

  it("says of a queued task only whether a runner is there", async () => {
    const id = await home.task("Queued", (task) => task.go(500));
    expect(await home.doing(id)).toEqual({ kind: "offline" });
    home.startRunner();
    expect(await home.doing(id)).toBeUndefined();
  });

  it("says of a task whose runner went away that no runner is there", async () => {
    const id = await home.task("Left", (task) => {
      task.go(900);
      task.step("running", turnAt("implement"));
      task.turn("implement");
    });
    expect(await home.doing(id)).toEqual({ kind: "offline" });
  });

  it("says of one that waits for a person to merge that it waits for that, with a runner or without", async () => {
    const id = await home.task("Merges", (task) => {
      task.go(905);
      task.write(
        {
          type: "command.retry_scheduled",
          payload: {
            visit: 1,
            run: 1,
            exitCode: 75,
            intervalSeconds: 30,
            dueAt: at(906),
            firstStartedAt: at(904),
            note: "waiting: a person must merge https://github.com/example-org/a/pull/7",
          },
        },
        { stage: "wait_for_ci" },
      );
      task.step("waiting_retry", {
        kind: "command",
        stage: "wait_for_ci",
        visit: 1,
      });
    });
    expect(await home.doing(id)).toEqual({ kind: "merge", since: at(905) });
  });

  it("says since when no runner has a task that was under way: its stop, or the end of its hold", async () => {
    const stopped = await home.task("Stopped", (task) => {
      underWayAt910(task);
      task.go(920);
      task.write({
        type: "runner.stopped",
        payload: { runner: "r.1", status: "running" },
      });
    });
    expect(await home.doing(stopped)).toEqual({
      kind: "offline",
      since: at(920),
    });
    // Its runner was gone without a word: it had the task for the hour of its lease.
    const gone = await home.task("Gone", (task) => {
      underWayAt910(task);
      task.runs();
      task.go(980);
    });
    expect(await home.doing(gone)).toEqual({
      kind: "offline",
      since: at(970),
    });
  });
});

describe("a task under way while no `ofs start` is there", () => {
  it("runs in every answer while an `ofs run` holds it, and is paused in every one when nobody does", async () => {
    const underWay = (request: string, held: boolean) =>
      home.task(request, (task) => {
        task.go(1000);
        task.step("running", turnAt("implement"));
        task.turn("implement");
        if (held) task.runs([]);
      });
    const left = await underWay("Left by its runner", false);
    const held = await underWay("Held by a terminal", true);

    const { machine, factories } = await json<OverviewResponse>(
      home.port,
      "/api/overview",
    );
    expect(machine.runtimeAlive).toBe(false);
    const listed = factories.find(({ id }) => id === home.factory)?.listed;
    expect(listed?.running).toEqual([held]);
    expect(listed?.paused).toContain(left);
    expect(listed?.paused).not.toContain(held);

    const { recent } = await json<FrameResponse>(home.port, "/api/frame");
    const pausedOf = (id: string) => recent.find((one) => one.id === id);
    expect(pausedOf(left)?.paused).toBe(true);
    expect(pausedOf(held)).toMatchObject({ status: "running" });
    expect(pausedOf(held)).not.toHaveProperty("paused");

    const own = async (id: string) =>
      (await json<TaskResponse>(home.port, `/api/task/${id}`)).task;
    expect(await own(left)).toMatchObject({
      doing: { kind: "offline" },
      turnInProgress: { runtimeAlive: false },
    });
    expect(await own(held)).toMatchObject({
      doing: { kind: "agent" },
      turnInProgress: { runtimeAlive: true },
    });
  });
});

describe("a task that ended", () => {
  it("says which check failed it, and after how many attempts", async () => {
    const id = await home.task("Failed", (task) => {
      for (const attempt of [1, 2, 3]) task.checkRan("browser", false, attempt);
      task.write({
        type: "task.failed",
        payload: {
          step: "check",
          reason:
            "stage implement gave up after 3 attempts (x-ofs.maxAttempts 2 counts re-asks, so 3 attempts at most): check browser failed",
        },
      });
      task.step("failed", turnAt("implement", 4));
    });
    expect(await home.doing(id)).toEqual({
      kind: "check-failed",
      name: "browser",
      attempts: 3,
    });
  });

  it("names no check where something else ended it", async () => {
    const id = await home.task("Failed otherwise", (task) => {
      task.checkRan("browser", false);
      task.write({
        type: "task.failed",
        payload: { step: "turn", reason: "the agent could not start" },
      });
      task.step("failed", turnAt("implement", 2));
    });
    expect(await home.doing(id)).toBeUndefined();
  });

  it("says who cancelled it and why, and nothing more once it was tried again", async () => {
    expect(await home.doing(await home.task("Cancelled", cancel))).toEqual({
      kind: "cancelled",
      reason: "Replaced by a smaller task",
      by: "sam",
    });
    const again = await home.task("Tried again", (task) => {
      cancel(task);
      task.write({
        type: "task.retried",
        payload: {
          by: "human",
          channel: "cli",
          previousFailure: "",
          position: { stack: [], phase: turnAt("implement") },
        },
      });
    });
    home.startRunner();
    expect(await home.doing(again)).toBeUndefined();
  });
});

describe("when the run of a task began", () => {
  const read = async (id: string) =>
    (await json<TaskResponse>(home.port, `/api/task/${id}`)).task;
  /** A run whose first step is a turn: `runner.started` comes with the commit of that step. */
  const turned = (task: Script, from: number, to: number) => {
    task.go(from);
    task.turn("implement");
    task.go(to);
    task.ended("implement");
    taken(task, to);
    task.step("running", turnAt("implement"));
  };
  const failedThenRetried = (task: Script) => {
    turned(task, 1400, 1410);
    task.step("failed", turnAt("implement"));
    retried(task, 1420);
  };

  it("is when a runner was first at work, not when it was made or taken again", async () => {
    const id = await home.task("Taken twice", (task) => {
      task.go(1300);
      turned(task, 1310, 1320);
      taken(task, 1340);
    });
    expect((await read(id)).runSince).toBe(at(1310));
  });

  it("is that of the last retry: nothing while it waits, and its turn as soon as that runs", async () => {
    const waits = await read(await home.task("Retried", failedThenRetried));
    expect(waits.status).toBe("queued");
    expect(waits.runSince).toBeUndefined();

    const id = await home.task("Works again", (task) => {
      failedThenRetried(task);
      task.go(1425);
      task.turn("implement");
      task.runs([]);
      task.go(1465);
    });
    const works = await read(id);
    expect(works).toMatchObject({ status: "running", runSince: at(1425) });
    expect(works.turnInProgress?.startedAt).toBe(at(1425));
    const now = await json<{ status: string }>(
      home.port,
      `/api/task/${id}/now`,
    );
    expect(now.status).toBe("running");
  });

  it("stays that of the turn once its step is committed", async () => {
    const id = await home.task("Went on", (task) => {
      failedThenRetried(task);
      turned(task, 1470, 1510);
    });
    expect(await read(id)).toMatchObject({
      status: "running",
      runSince: at(1470),
    });
  });

  it("does not make a task run whose runner left before the first step ended", async () => {
    const id = await home.task("Left again", (task) => {
      failedThenRetried(task);
      task.go(1520);
      task.turn("implement");
    });
    expect((await read(id)).status).toBe("queued");
  });
});
