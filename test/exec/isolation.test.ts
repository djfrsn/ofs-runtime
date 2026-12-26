// @module-tag data
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { LeaseLostError, TaskBusyError } from "../../src/exec/errors.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { answerGate, GateAnswerError } from "../../src/exec/gates.js";
import { taskWorkspacePath } from "../../src/exec/home.js";
import { Store } from "../../src/exec/store.js";
import { drive, useTempHome } from "./helpers.js";
import { sampleFactory, sampleScript } from "./sample.js";

const ctx = useTempHome();

/** Every turn waits a little, with different delays per factory, so the runs interleave. */
function slow(delayMs: number): FakeRule[] {
  return [
    {
      kind: "stage",
      stage: "assess",
      reply: { ...reply.done({ plan: "p", risk: "low" }), delayMs },
    },
    {
      kind: "stage",
      stage: "implement",
      reply: {
        ...reply.done({ summary: "s" }),
        files: { "change.txt": "ready\n" },
        delayMs,
      },
    },
    {
      kind: "stage",
      stage: "review",
      reply: { ...reply.done({ verdict: "approved" }), delayMs },
    },
  ];
}

describe("isolation between factories", () => {
  it("keeps two factories under one OFS_HOME apart while both run", async () => {
    const fa = sampleFactory(ctx.home, "alpha");
    const fb = sampleFactory(ctx.home, "beta");
    const sa = Store.open(fa);
    const sb = Store.open(fb);
    const ea = new Executor({
      factory: fa,
      store: sa,
      driver: new FakeAgent(sampleScript(slow(3)), { sessions: sa.sessions }),
    });
    const eb = new Executor({
      factory: fb,
      store: sb,
      driver: new FakeAgent(sampleScript(slow(5)), { sessions: sb.sessions }),
    });
    const ta = ea.createTask("Alpha request.");
    const tb = eb.createTask("Beta request.");

    const [ra, rb] = await Promise.all([
      drive(ea, ta.id, [{ gate: "go_live", choice: "ship" }]),
      drive(eb, tb.id, [{ gate: "go_live", choice: "ship" }]),
    ]);
    expect(ra.outcome.status).toBe("completed");
    expect(rb.outcome.status).toBe("completed");

    // The logs interleaved in time but each holds only its own factory's events.
    expect(
      sa
        .allEvents()
        .every((e) => e.factoryId === sa.factoryId && e.taskId === ta.id),
    ).toBe(true);
    expect(
      sb
        .allEvents()
        .every((e) => e.factoryId === sb.factoryId && e.taskId === tb.id),
    ).toBe(true);

    // Distinct files and folders.
    expect(sa.factoryId).not.toBe(sb.factoryId);
    expect(sa.paths.stateDb).not.toBe(sb.paths.stateDb);
    expect(existsSync(sa.paths.stateDb) && existsSync(sb.paths.stateDb)).toBe(
      true,
    );
    const wa = taskWorkspacePath(sa.paths, ta.id);
    const wb = taskWorkspacePath(sb.paths, tb.id);
    expect(wa).not.toBe(wb);
    expect(existsSync(wa) && existsSync(wb)).toBe(true);

    // Each store holds only its own tasks, gates and sessions.
    expect(sa.listTasks().map((t) => t.id)).toEqual([ta.id]);
    expect(sb.listTasks().map((t) => t.id)).toEqual([tb.id]);
    expect(sa.listGates().every((g) => g.taskId === ta.id)).toBe(true);
    expect(sb.listGates().every((g) => g.taskId === tb.id)).toBe(true);
    expect(
      sa.listSessions().every((s) => s.sessionKey.startsWith(`${ta.id}:`)),
    ).toBe(true);
    expect(
      sb.listSessions().every((s) => s.sessionKey.startsWith(`${tb.id}:`)),
    ).toBe(true);
    expect(sa.listSessions().length).toBeGreaterThan(0);

    // An id of one factory cannot be read or answered through the other's store.
    expect(sb.getTask(ta.id)).toBeUndefined();
    expect(sb.events(ta.id)).toEqual([]);
    expect(sb.taskState(ta.id)).toBeUndefined();
    const gateA = sa.listGates()[0]?.id ?? "";
    expect(sb.getGate(gateA)).toBeUndefined();
    expect(() => answerGate(sb, gateA, { choice: "ship" }, "someone")).toThrow(
      GateAnswerError,
    );
    await expect(eb.run(ta.id)).rejects.toThrow(/no task/);

    sa.close();
    sb.close();
  });

  it("refuses to open a database that belongs to another factory", () => {
    const fa = sampleFactory(ctx.home, "alpha");
    const store = Store.open(fa);
    const file = store.paths.stateDb;
    store.close();
    const db = new DatabaseSync(file);
    db.prepare(
      "UPDATE meta SET value = 'beta-00000000' WHERE key = 'factory_id'",
    ).run();
    db.close();
    expect(() => Store.open(fa)).toThrow(/belongs to factory beta-00000000/);
  });
});

describe("concurrency within one factory", () => {
  it("runs two tasks of one factory at the same time on separate connections", async () => {
    const factory = sampleFactory(ctx.home);
    const s1 = Store.open(factory);
    const s2 = Store.open(factory);
    const e1 = new Executor({
      factory,
      store: s1,
      driver: new FakeAgent(sampleScript(slow(4)), { sessions: s1.sessions }),
    });
    const e2 = new Executor({
      factory,
      store: s2,
      driver: new FakeAgent(sampleScript(slow(2)), { sessions: s2.sessions }),
    });
    const t1 = e1.createTask("First.");
    const t2 = e2.createTask("Second.");
    const [r1, r2] = await Promise.all([
      drive(e1, t1.id, [{ gate: "go_live", choice: "ship" }]),
      drive(e2, t2.id, [{ gate: "go_live", choice: "ship" }]),
    ]);
    expect([r1.outcome.status, r2.outcome.status]).toEqual([
      "completed",
      "completed",
    ]);
    expect(
      s1
        .listTasks()
        .map((t) => t.id)
        .toSorted(),
    ).toEqual([t1.id, t2.id].toSorted());
    const seqs = s1.allEvents().map((e) => e.seq);
    expect(seqs).toEqual(seqs.toSorted((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    // Both tasks' run events are interleaved in the one factory log (creation events left out).
    const owners = s1
      .allEvents()
      .filter(
        (e) =>
          e.type !== "task.created" &&
          !(e.type === "scope.entered" && e.payload.scope === "root"),
      )
      .map((e) => e.taskId);
    const switches = owners.filter(
      (o, i) => i > 0 && o !== owners[i - 1],
    ).length;
    expect(switches).toBeGreaterThanOrEqual(3);
    s1.close();
    s2.close();
  });

  it("stops a live runner that lost its lease to another, without duplicating steps", async () => {
    const factory = sampleFactory(ctx.home);
    const sa = Store.open(factory);
    const sb = Store.open(factory, { now: () => Date.now() + 10 * 60_000 }); // past runner A's lease
    let entered: (() => void) | undefined;
    const inTurn = new Promise<void>((r) => (entered = r));
    let release: (() => void) | undefined;
    const parked = new Promise<void>((r) => (release = r));
    const script = sampleScript();
    const ea = new Executor({
      factory,
      store: sa,
      driver: new FakeAgent(async (t) => {
        if (t.meta.stage === "assess") {
          entered?.();
          await parked;
        }
        return script(t);
      }),
    });
    const eb = new Executor({
      factory,
      store: sb,
      driver: new FakeAgent(sampleScript()),
    });
    const task = ea.createTask("Add a --quiet flag.");
    const a = ea.run(task.id);
    await inTurn;
    // Runner A looks dead: B takes over and gets the task to the release gate.
    expect((await eb.run(task.id)).status).toBe("waiting_gate");
    release?.();
    await expect(a).rejects.toBeInstanceOf(LeaseLostError);
    const events = sa.events(task.id);
    expect(
      events.filter(
        (e) =>
          e.type === "turn.completed" &&
          e.stage === "assess" &&
          e.payload.kind === "stage",
      ),
    ).toHaveLength(1);
    const steps = events
      .filter((e) => e.type === "step.committed")
      .map((e) => JSON.stringify(e.payload.position));
    expect(new Set(steps).size).toBe(steps.length);
    expect(
      events.some(
        (e) => e.type === "runner.started" && e.payload.takeover !== undefined,
      ),
    ).toBe(true);
    expect(sa.getTask(task.id)?.status).toBe("waiting_gate");
    sa.close();
    sb.close();
  });

  it("lets only one runner work on a task at a time", async () => {
    const factory = sampleFactory(ctx.home);
    const s1 = Store.open(factory);
    const s2 = Store.open(factory);
    const e1 = new Executor({
      factory,
      store: s1,
      driver: new FakeAgent(sampleScript(slow(5))),
    });
    const e2 = new Executor({
      factory,
      store: s2,
      driver: new FakeAgent(sampleScript(slow(5))),
    });
    const task = e1.createTask("Only once.");
    const first = e1.run(task.id);
    await expect(e2.run(task.id)).rejects.toBeInstanceOf(TaskBusyError);
    await expect(e1.run(task.id)).rejects.toBeInstanceOf(TaskBusyError);
    expect((await first).status).toBe("waiting_gate");
    // Released: the next run is allowed.
    expect((await e2.run(task.id)).status).toBe("waiting_gate");
    s1.close();
    s2.close();
  });
});
