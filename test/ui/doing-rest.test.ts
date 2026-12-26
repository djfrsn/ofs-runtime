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
