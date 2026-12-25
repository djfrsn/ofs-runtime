/**
 * Checkpoints as the pages of a task and of a blueprint read them (`GET
 * /api/task/<id>/checkpoints`, `GET /api/factory/<id>/checkpoints`): over tasks that really ran, with
 * a fake agent, up to a checkpoint and past one.
 */
import { rmSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { ReadHome } from "../../src/runtime/read.js";
import type {
  BlueprintCheckpointsResponse,
  TaskCheckpointsResponse,
} from "../../src/ui/server/api/checkpoint-types.js";
import { checkpointLines } from "../../src/ui/server/api/factory-checkpoints.js";
import { gateIdFrom } from "../runtime/helpers.js";
import {
  addCheckpoints,
  taskAtShip,
  withCheckpoints,
  withoutCheckpoints,
} from "./checkpoint-helpers.js";
import { http, json, PAGE_ROOT, startUiServer } from "./helpers.js";

const undo: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const step of undo.splice(0).toReversed()) await step();
});

/** A task at its gate `ship`, and the server over its home. */
async function atShip(change?: (dir: string) => void) {
  const at = await taskAtShip(change);
  undo.push(() => rmSync(at.root, { recursive: true, force: true }));
  const reader = new ReadHome({ env: at.env });
  undo.push(() => reader.close());
  const server = await startUiServer({
    home: reader,
    port: 0,
    webRoot: PAGE_ROOT,
  });
  undo.push(() => server.close());
  return {
    ...at,
    port: server.port,
    task: () =>
      json<TaskCheckpointsResponse>(
        server.port,
        `/api/task/${at.id}/checkpoints`,
      ),
    blueprint: () =>
      json<BlueprintCheckpointsResponse>(
        server.port,
        `/api/factory/${at.factory}/checkpoints`,
      ),
  };
}

const TIME = expect.stringMatching(/^\d{4}-\d\d-\d\dT/);

describe("GET /api/task/<id>/checkpoints", () => {
  it("says of a task that stopped at a checkpoint what ran, what it went past, what was approved ahead and what is still to come", async () => {
    const t = await atShip(withCheckpoints);
    const checkpoints = [
      { name: "docs-done", stage: "docs" },
      { name: "polished", stage: "polish" },
    ];
    expect(await t.task()).toEqual({
      checkpoints,
      preApproved: [],
      reached: [],
    });
    const out = await t.run(["answer", t.ship, "approve", "--to", "polished"]);
    const answer = await t.task();
    const by = { to: "polished", sinceGate: "ship", at: TIME };
    expect(answer).toEqual({
      checkpoints,
      runTo: { to: "polished", gate: "ship" },
      preApproved: [
        {
          gateId: expect.stringMatching(/^g-/),
          gate: "docs-ok",
          stage: "docs",
          byGate: "ship",
          byGateId: t.ship,
          answerEvent: expect.any(String),
          to: "polished",
          at: TIME,
        },
      ],
      reached: [
        { checkpoint: "docs-done", stage: "docs", stopped: false, ...by },
        { checkpoint: "polished", stage: "polish", stopped: true, ...by },
      ],
      stop: {
        gateId: gateIdFrom(out),
        checkpoint: "polished",
        stage: "polish",
        sinceGate: "ship",
        stoppedAt: TIME,
        stagesRun: ["docs", "polish"],
        // Both stages changed the same file.
        filesChanged: 1,
        checks: { passed: 1, total: 1 },
        cost: expect.objectContaining({ usd: null, notReported: 2 }),
        targets: ["next"],
        ahead: [
          { name: "report", kind: "stage" },
          { name: "sent", kind: "gate" },
        ],
      },
    });
    // The answer it names is the one a person gave at `ship`.
    const event = await json<object>(
      t.port,
      `/api/task/${t.id}/events?limit=500`,
    );
    expect(JSON.stringify(event)).toContain(
      answer.preApproved[0]?.answerEvent ?? "no event",
    );
    expect(JSON.stringify(answer)).not.toContain(t.root);
  });

  it("counts from the answer again after a stage was sent back, and has no stop once the task went on", async () => {
    const t = await atShip(withCheckpoints);
    const first = gateIdFrom(
      await t.run(["answer", t.ship, "approve", "--to", "docs-done"]),
    );
    expect((await t.task()).stop?.ahead.map(({ name }) => name)).toEqual([
      "polish",
      "polished",
      "report",
      "sent",
    ]);
    const second = gateIdFrom(
      await t.run(["answer", first, "iterate", "--text", "shorter"]),
    );
    const again = await t.task();
    expect(second).not.toBe(first);
    expect(again.stop).toMatchObject({
      gateId: second,
      checkpoint: "docs-done",
      stagesRun: ["docs"],
      cost: { notReported: 2 },
    });
    expect(again.reached.map(({ stopped }) => stopped)).toEqual([true, true]);
    await t.run(["answer", second, "continue"]);
    const on = await t.task();
    expect(on.stop).toBeUndefined();
    expect(on.runTo).toBeUndefined();
    // Nothing said how far it runs when it came past `polished`: nothing was passed on the way to a target.
    expect(on.reached).toEqual(again.reached);
  });

  it("says stopped, and not passed, where the next stage was the target and has a checkpoint, and counts the stop", async () => {
    const t = await atShip(withCheckpoints);
    await t.run(["answer", t.ship, "approve", "--to", "next"]);
    const answer = await t.task();
    expect(answer.reached).toEqual([
      {
        checkpoint: "docs-done",
        stage: "docs",
        stopped: true,
        to: "next",
        sinceGate: "ship",
        at: TIME,
      },
    ]);
    expect(answer.stop).toMatchObject({
      checkpoint: "docs-done",
      stage: "docs",
      stagesRun: ["docs"],
    });
    expect(
      (await t.blueprint()).checkpoints.map(({ name, tasks }) => [name, tasks]),
    ).toEqual([
      ["docs-done", 1],
      ["polished", 0],
    ]);
  });

  it("names no checkpoint for a factory without any, also where a task stopped after its next stage", async () => {
    const t = await atShip();
    await t.run(["answer", t.ship, "approve", "--to", "next"]);
    expect(await t.task()).toEqual({
      checkpoints: [],
      runTo: { to: "next", gate: "ship" },
      preApproved: [],
      reached: [],
    });
    expect(
      (await http(t.port, "/api/task/t-none0000/checkpoints")).status,
    ).toBe(404);
    expect((await http(t.port, "/api/task/..%2Fx/checkpoints")).status).toBe(
      400,
    );
  });
});

describe("a checkpoint declared after a task stopped", () => {
  it("does not say that a task stopped at a checkpoint the factory got later, also once the change is accepted", async () => {
    const t = await atShip(withoutCheckpoints);
    await t.run(["answer", t.ship, "approve", "--to", "next"]);
    addCheckpoints(t.dir);
    const counts = async () =>
      (await t.blueprint()).checkpoints.map(({ name, tasks }) => [name, tasks]);
    const none = [
      ["docs-done", 0],
      ["polished", 0],
    ];
    expect(await counts()).toEqual(none);
    await t.run(["accept", t.id, "--no-run"]);
    const answer = await t.task();
    // The task runs under the new files now, and stopped under the old ones.
    expect(answer.checkpoints.map(({ name }) => name)).toEqual([
      "docs-done",
      "polished",
    ]);
    expect(answer.runTo).toEqual({ to: "next", gate: "ship" });
    expect(answer.reached).toEqual([]);
    expect(answer.stop).toBeUndefined();
    expect(await counts()).toEqual(none);
  });
});

describe("GET /api/factory/<id>/checkpoints", () => {
  it("gives the checkpoints with the tasks that stopped at each, the rule of each gate, and the lines that say so", async () => {
    const t = await atShip(withCheckpoints);
    await t.run(["answer", t.ship, "approve", "--to", "polished"]);
    const answer = await t.blueprint();
    expect(answer).toEqual({
      checkpoints: [
        {
          name: "docs-done",
          after: "docs",
          gate: "docs-ok",
          before: "polish",
          tasks: 0,
        },
        { name: "polished", after: "polish", before: "report", tasks: 1 },
      ],
      gates: [
        { gate: "ship", stage: "implement" },
        { gate: "docs-ok", stage: "docs", answer: "yes" },
        { gate: "sent", stage: "report" },
      ],
      source: {
        file: "factory.yaml",
        text: [
          "checkpoints:",
          "  # Where a person looks at the text.",
          "  - name: docs-done",
          "    stage: docs",
          "  - name: polished",
          "    stage: polish",
        ].join("\n"),
      },
    });
    expect(JSON.stringify(answer)).not.toContain(t.root);
  });

  it("names none for a factory that declares none, and refuses a factory that is not registered", async () => {
    const t = await atShip();
    expect(await t.blueprint()).toEqual({
      checkpoints: [],
      gates: [{ gate: "ship", stage: "implement" }],
    });
    expect(
      (await http(t.port, "/api/factory/not-there/checkpoints")).status,
    ).toBe(404);
  });

  it("has no lines for checkpoints the file does not hold itself", () => {
    expect(checkpointLines("extends: x\n")).toBeUndefined();
    expect(checkpointLines("blueprint:\n  x-ofs: { checkpoints: [] }\n")).toBe(
      "checkpoints: []",
    );
  });
});
