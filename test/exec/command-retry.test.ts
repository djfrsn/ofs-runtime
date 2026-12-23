/**
 * A command stage that asks to be run again later (`x-ofs.run.retry`, docs/execution.md): a wait
 * met on a later run, the outputs of the run that succeeded, the recorded due time a restarted
 * process resumes at, each limit that ends the waiting, and `ofs retry` with fresh limits.
 *
 * Deterministic: the commands are `sh` one-liners in a scratch `OFS_HOME`, and time comes from a
 * fake clock the store is opened with. Nothing sleeps.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { waitingNote } from "../../src/exec/command-stage.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { retryTask } from "../../src/exec/interventions.js";
import { Store } from "../../src/exec/store.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import type { OfsEvent } from "../../src/exec/events.js";
import type { Json, JsonObject } from "../../src/model/types.js";
import { makeFactory, useTempHome, type StageSpec } from "./helpers.js";

const ctx = useTempHome();

/** A clock the test moves by hand; the store and the executor read it. */
function fakeClock(at = 1_700_000_000_000) {
  const clock = {
    now: at,
    tick(ms: number) {
      clock.now += ms;
    },
  };
  return clock;
}

/** `report` (an agent stage) and `measure` (the command stage under test), then end. */
function factory(home: string, run: JsonObject) {
  const measure: StageSpec = {
    worker: "foreman",
    prompt: "The command says whether the thing it waits for has happened.",
    outputs: "What the command wrote to its outputs file.",
    x: { run },
    to: "end",
  };
  return makeFactory({
    name: "retries",
    root: `${home}/checkouts/retries`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "report",
      stages: {
        report: {
          worker: "foreman",
          prompt: "Say what to wait for.",
          to: "measure",
        },
        measure,
      },
    },
  });
}

const REPORT = [
  {
    kind: "stage" as const,
    stage: "report",
    reply: reply.done({ what: "the build" }),
  },
];

function newExecutor(
  effective: ReturnType<typeof factory>,
  store: Store,
): Executor {
  return new Executor({
    factory: effective,
    store,
    driver: new FakeAgent(scriptTable(REPORT), { sessions: store.sessions }),
  });
}

/**
 * A command that counts its runs in a file of the task folder and succeeds on the `nth` one: the
 * wait of the example factory, written as a `sh` one-liner.
 */
function countingCommand(nth: number): string {
  return [
    'count=$(cat "$OFS_STAGE.runs" 2>/dev/null || echo 0)',
    "count=$((count + 1))",
    'printf %s "$count" > "$OFS_STAGE.runs"',
    `if [ "$count" -lt ${nth} ]; then exit 75; fi`,
    `printf '{"runs":%s}' "$count" > "$OFS_OUTPUTS_FILE"`,
  ].join("; ");
}

/** The outputs the stage ended with, from its `output.accepted` event. */
function accepted(events: readonly OfsEvent[]): Json | undefined {
  const event = events.find(
    (e) => e.type === "output.accepted" && e.stage === "measure",
  );
  return event?.type === "output.accepted" ? event.payload.outputs : undefined;
}

/** Due times the log recorded, in order. */
function scheduled(events: readonly OfsEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "command.retry_scheduled" ? [e.payload.dueAt] : [],
  );
}

const WAIT = {
  shell: "sh",
  exitCodes: { 0: "success", default: "retry" },
  retry: { intervalSeconds: 30, maxRuns: 5 },
};

describe("a command stage that asks to be run again", () => {
  it("runs the command on the interval until it succeeds, with the outputs of that run", async () => {
    const clock = fakeClock();
    const effective = factory(ctx.home, {
      ...WAIT,
      command: countingCommand(3),
    });
    const store = Store.open(effective, { now: () => clock.now });
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Wait for the build.");

    const first = await executor.run(task.id);
    expect(first.status).toBe("waiting_retry");
    // The task holds a due time, in its row and in its log, and nothing else is due.
    const due = store.getTask(task.id)?.retryDueAt;
    expect(due).toBe(clock.now + 30_000);
    expect(scheduled(store.events(task.id))).toEqual([
      new Date(due ?? 0).toISOString(),
    ]);
    // Running again before the time has come does nothing at all.
    const events = store.countTaskEvents(task.id);
    expect((await executor.run(task.id)).status).toBe("waiting_retry");
    expect(store.countTaskEvents(task.id)).toBe(events);

    clock.tick(30_000);
    expect((await executor.run(task.id)).status).toBe("waiting_retry");
    clock.tick(30_000);
    const third = await executor.run(task.id);
    expect(third.failureReason).toBeUndefined();
    expect(third.status).toBe("completed");

    const log = store.events(task.id);
    // Three runs: two that asked for another and the one that succeeded.
    expect(log.filter((e) => e.type === "command.started")).toHaveLength(3);
    expect(scheduled(log)).toHaveLength(2);
    // Only the successful run's outputs are the stage's; the earlier files were discarded.
    expect(accepted(log)).toEqual({ runs: 3 });
    expect(store.outputs(task.id)["measure"]?.outputs).toEqual({ runs: 3 });
    // The due time is gone from the row once the run it was for has started.
    expect(store.getTask(task.id)?.retryDueAt).toBeUndefined();
    store.close();
  });

  it("holds no visit or attempt against the runs: they are runs of one visit", async () => {
    const clock = fakeClock();
    const effective = factory(ctx.home, {
      ...WAIT,
      command: countingCommand(3),
    });
    const store = Store.open(effective, { now: () => clock.now });
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Wait for the build.");
    for (let i = 0; i < 3; i += 1) {
      await executor.run(task.id);
      clock.tick(30_000);
    }
    expect(store.visitCount(task.id, "measure")).toBe(1);
    expect(
      store
        .events(task.id)
        .filter((e) => e.type === "visit.counted" && e.stage === "measure"),
    ).toHaveLength(1);
    store.close();
  });

  it("verifies clean while it waits, and rebuilds the due time from the log alone", async () => {
    const clock = fakeClock();
    const effective = factory(ctx.home, {
      ...WAIT,
      command: countingCommand(3),
    });
    const store = Store.open(effective, { now: () => clock.now });
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Wait for the build.");
    await executor.run(task.id);

    const verification = verifyTaskState(store, task.id);
    expect(verification.differences).toEqual([]);
    expect(verification.consistent).toBe(true);
    const fromLog = rebuildTaskState(store.events(task.id));
    expect(fromLog.status).toBe("waiting_retry");
    expect(fromLog.retryDueAt).toBe(store.getTask(task.id)?.retryDueAt);
    store.close();
  });
});

describe("a process that starts in the middle of a wait", () => {
  it("resumes at the recorded due time, not a full interval after its own start", async () => {
    const clock = fakeClock();
    const effective = factory(ctx.home, {
      ...WAIT,
      command: countingCommand(2),
    });
    const store = Store.open(effective, { now: () => clock.now });
    const task = newExecutor(effective, store).createTask("Wait.");
    await newExecutor(effective, store).run(task.id);
    const due = store.getTask(task.id)?.retryDueAt ?? 0;

    // A second process, 20 of the 30 seconds in: nothing is due yet.
    clock.tick(20_000);
    const second = newExecutor(effective, store);
    expect((await second.run(task.id)).status).toBe("waiting_retry");
    expect(store.getTask(task.id)?.retryDueAt).toBe(due);
    // At the recorded time the command runs, although this process has been up for 10 s only.
    clock.tick(10_000);
    expect((await second.run(task.id)).status).toBe("completed");
    expect(
      store.events(task.id).filter((e) => e.type === "command.started"),
    ).toHaveLength(2);
    store.close();
  });

  it("runs a due time already in the past once, not once per missed interval", async () => {
    const clock = fakeClock();
    const effective = factory(ctx.home, {
      ...WAIT,
      command: countingCommand(2),
    });
    const store = Store.open(effective, { now: () => clock.now });
    const task = newExecutor(effective, store).createTask("Wait.");
    await newExecutor(effective, store).run(task.id);
    // Ten intervals went by while nothing ran.
    clock.tick(300_000);
    expect((await newExecutor(effective, store).run(task.id)).status).toBe(
      "completed",
    );
    expect(
      store.events(task.id).filter((e) => e.type === "command.started"),
    ).toHaveLength(2);
    store.close();
  });
});

describe("the limit that ends the waiting", () => {
  it("fails the task when maxRuns is reached, naming the limit, the runs and the last code", async () => {
    const clock = fakeClock();
    const effective = factory(ctx.home, {
      shell: "sh",
      command: "exit 75",
      exitCodes: { 0: "success", default: "retry" },
      retry: { intervalSeconds: 10, maxRuns: 3 },
    });
    const store = Store.open(effective, { now: () => clock.now });
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Wait for something that never comes.");
    let outcome = await executor.run(task.id);
    for (let i = 0; i < 5 && outcome.status === "waiting_retry"; i += 1) {
      clock.tick(10_000);
      outcome = await executor.run(task.id);
    }
    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toContain("maxRuns 3 is reached");
    expect(outcome.failureReason).toContain("after 3 runs over 20s");
    expect(outcome.failureReason).toContain("exit code 75");
    expect(
      store.events(task.id).filter((e) => e.type === "command.started"),
    ).toHaveLength(3);
    store.close();
  });

  it("fails the task when the next run would start after timeoutSeconds", async () => {
    const clock = fakeClock();
    const effective = factory(ctx.home, {
      shell: "sh",
      command: "exit 75",
      exitCodes: { 0: "success", default: "retry" },
      retry: { intervalSeconds: 30, timeoutSeconds: 45 },
    });
    const store = Store.open(effective, { now: () => clock.now });
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Wait with a deadline.");
    expect((await executor.run(task.id)).status).toBe("waiting_retry");
    clock.tick(30_000);
    const outcome = await executor.run(task.id);
    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toContain("timeoutSeconds 45");
    expect(outcome.failureReason).toContain("after 2 runs over 30s");
    expect(outcome.failureReason).toContain("exit code 75");
    store.close();
  });

  it("starts the command again with fresh limits after `ofs retry`", async () => {
    const clock = fakeClock();
    const effective = factory(ctx.home, {
      ...WAIT,
      command: countingCommand(4),
      retry: { intervalSeconds: 10, maxRuns: 2 },
    });
    const store = Store.open(effective, { now: () => clock.now });
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Wait.");
    await executor.run(task.id);
    clock.tick(10_000);
    expect((await executor.run(task.id)).status).toBe("failed");

    retryTask(store, task.id, { by: "person", channel: "cli" });
    // The retry starts the command at once (no due time left) and the limit counts from zero.
    const third = await executor.run(task.id);
    expect(third.status).toBe("waiting_retry");
    clock.tick(10_000);
    const fourth = await executor.run(task.id);
    expect(fourth.failureReason).toBeUndefined();
    expect(fourth.status).toBe("completed");
    expect(accepted(store.events(task.id))).toEqual({ runs: 4 });
    store.close();
  });
});

describe("a wait whose interval grows (x-ofs.run.retry.backoff)", () => {
  it("waits longer after every run of a visit, up to the cap, and records each interval", async () => {
    const clock = fakeClock();
    const effective = factory(ctx.home, {
      ...WAIT,
      retry: {
        intervalSeconds: 30,
        timeoutSeconds: 7200,
        backoff: { factor: 1.5, maxSeconds: 100 },
      },
      command: countingCommand(6),
    });
    const store = Store.open(effective, { now: () => clock.now });
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Wait.");
    const waits: number[] = [];
    for (let run = 1; run < 6; run += 1) {
      const before = clock.now;
      expect((await executor.run(task.id)).status).toBe("waiting_retry");
      const due = store.getTask(task.id)?.retryDueAt ?? 0;
      waits.push((due - before) / 1000);
      // A second before the due time nothing runs; at it, the next run does.
      clock.now = due - 1000;
      expect((await executor.run(task.id)).status).toBe("waiting_retry");
      expect(store.getTask(task.id)?.retryDueAt).toBe(due);
      clock.now = due;
    }
    expect(waits).toEqual([30, 45, 68, 100, 100]);
    expect(
      store
        .events(task.id)
        .flatMap((e) =>
          e.type === "command.retry_scheduled"
            ? [e.payload.intervalSeconds]
            : [],
        ),
    ).toEqual(waits);
    expect((await executor.run(task.id)).status).toBe("completed");
    store.close();
  });

  it("refuses a factor that does not grow and a cap under the interval", async () => {
    for (const backoff of [
      { factor: 1, maxSeconds: 300 },
      { factor: 2, maxSeconds: 10 },
    ]) {
      const effective = factory(ctx.home, {
        ...WAIT,
        retry: { intervalSeconds: 30, maxRuns: 5, backoff },
        command: "true",
      });
      const store = Store.open(effective);
      const run = async () => {
        const executor = newExecutor(effective, store);
        return executor.run(executor.createTask("Wait.").id);
      };
      const ended = await run();
      expect(ended.status).toBe("failed");
      expect(ended.failureReason).toMatch(/backoff needs a factor above 1/);
      store.close();
    }
  });
});

describe("what a waiting run says (waitingNote)", () => {
  it("is one line whatever the file's text holds, and nothing when the file says nothing", () => {
    const file = join(ctx.home, "outputs.json");
    const said = (text: string) => {
      writeFileSync(file, text);
      return waitingNote(file);
    };
    expect(said(JSON.stringify({ waiting: "in the\nqueue\u001b\t now" }))).toBe(
      "in the queue now",
    );
    expect(said(JSON.stringify({ waiting: "  " }))).toBeUndefined();
    expect(said(JSON.stringify({ waiting: 3 }))).toBeUndefined();
    expect(said(JSON.stringify({ result: "merged" }))).toBeUndefined();
    expect(said('{"waiting":"a raw\nnew line"}')).toBeUndefined();
    expect(said("")).toBeUndefined();
  });
});

describe("the crash rule of a waiting command stage", () => {
  it("does not run a command again that started and has no end, but continues a recorded wait", async () => {
    const clock = fakeClock();
    const effective = factory(ctx.home, {
      ...WAIT,
      command: countingCommand(2),
    });
    const store = Store.open(effective, { now: () => clock.now });
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Wait.");
    // A recorded wait with no run in flight continues by itself.
    expect((await executor.run(task.id)).status).toBe("waiting_retry");

    // What a process that died during the second run would leave: a start with no end.
    store.append(
      task.id,
      [
        {
          type: "command.started",
          payload: {
            visit: 1,
            run: 2,
            shell: "sh",
            command: "measure",
            outputsFile: `commands/${task.id}/measure-1.json`,
          },
        },
      ],
      { runId: `${task.id}/root`, stage: "measure" },
    );
    clock.tick(30_000);
    const after = await executor.run(task.id);
    expect(after.status).toBe("failed");
    expect(after.failureReason).toContain("may have had effects");
    expect(after.failureReason).toContain("ofs retry");
    store.close();
  });

  it("runs a command again that started and has no end when its factory says it may (x-ofs.run.rerun), and records what a waiting run says", async () => {
    const clock = fakeClock();
    const effective = factory(ctx.home, {
      ...WAIT,
      rerun: true,
      // A run that waits says what for; the note is cut to 200. No backslash in the command:
      // how one reaches `printf` differs between the shells this runs under.
      command: countingCommand(3).replace(
        "exit 75",
        `printf '{"waiting":"the  build of ${"x".repeat(300)}"}' > "$OFS_OUTPUTS_FILE"; exit 75`,
      ),
    });
    const store = Store.open(effective, { now: () => clock.now });
    const executor = newExecutor(effective, store);
    const task = executor.createTask("Wait.");
    expect((await executor.run(task.id)).status).toBe("waiting_retry");
    const note = store
      .events(task.id)
      .flatMap((e) =>
        e.type === "command.retry_scheduled" ? [e.payload.note] : [],
      )[0];
    expect(note).toMatch(/^the build of x+…$/);
    expect(note).toHaveLength(200);
    // What a process that died during the second run would leave: a start with no end.
    store.append(
      task.id,
      [
        {
          type: "command.started",
          payload: {
            visit: 1,
            run: 2,
            shell: "sh",
            command: "measure",
            outputsFile: `commands/${task.id}/measure-1.json`,
          },
        },
      ],
      { runId: `${task.id}/root`, stage: "measure" },
    );
    clock.tick(30_000);
    const after = await executor.run(task.id);
    expect(after.failureReason).toBeUndefined();
    expect(after.status).toBe("waiting_retry");
    clock.tick(30_000);
    expect((await executor.run(task.id)).status).toBe("completed");
    store.close();
  });
});
