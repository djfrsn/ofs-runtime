// @module-tag protection
/**
 * `factory/land/queue.mjs` as the command stage of a scripted factory, as docs/delivery.md
 * ("Landing through a merge queue") declares it: an implement stage with the gate, the command
 * stage, and the edge back on "failed". A fake `gh`, a fake clock and a scratch `OFS_HOME`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject } from "../../src/model/types.js";
import { drive, makeFactory, useTempHome } from "../exec/helpers.js";
import {
  added,
  adds,
  callsOf,
  checks,
  PR_URL,
  pull,
  QUEUE_SCRIPT,
  removed,
} from "./queue-forge.js";
import { fakeGh } from "../helpers/fake-gh.js";

const ctx = useTempHome();
const MINUTE = 60_000;

/** implement (with the gate `ship`) -> land -> implement on "failed", end on "merged". */
function landingFactory(run: JsonObject) {
  return makeFactory({
    name: "landing",
    root: `${ctx.home}/checkouts/landing`,
    workers: {
      foreman: { role: "foreman" },
      implementer: { role: "worker" },
    },
    blueprint: {
      worker: "foreman",
      start: "implement",
      stages: {
        implement: {
          worker: "implementer",
          gates: {
            ship: {
              prompt: "Merge this change?",
              outputs: "'ship' or 'rework'",
              x: { answers: ["ship", "rework"] },
            },
          },
          to: [
            {
              to: "implement",
              when: "The gate was answered 'rework'.",
              x: { when: { gate: "ship", equals: "rework" } },
            },
            {
              to: "land",
              when: "The gate was answered 'ship'.",
              x: { when: { gate: "ship", equals: "ship" } },
            },
            { to: "end", when: "The gate did not open." },
          ],
        },
        land: {
          worker: "foreman",
          x: { run },
          to: [
            {
              to: "implement",
              when: "The queue dropped the pull request twice.",
              x: { when: { output: "result", equals: "failed" } },
            },
            {
              to: "end",
              when: "The pull request has merged.",
              x: { when: { output: "result", equals: "merged" } },
            },
          ],
        },
      },
    },
  });
}

/** The factory with `run` as its command stage, a clock moved by hand and a fake `gh`. */
function setup(run: JsonObject) {
  const clock = { now: Date.parse("2026-12-21T12:00:00Z") };
  const gh = fakeGh(ctx.home, []);
  const effective = landingFactory(run);
  const store = Store.open(effective, { now: () => clock.now });
  const agent = new FakeAgent(
    scriptTable([
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done({ pullRequest: PR_URL }),
      },
    ]),
    { sessions: store.sessions },
  );
  const executor = new Executor({
    factory: effective,
    store,
    driver: agent,
    commands: { parent: { ...process.env, ...gh.env }, pass: gh.passNames },
  });
  const task = executor.createTask("Add a greeting.");
  return { clock, gh, store, agent, executor, taskId: task.id };
}

/** The visits the task counted, in order. */
function visits(events: readonly OfsEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "visit.counted" ? [`${e.stage} ${e.payload.visit}`] : [],
  );
}

const SHIP = [{ gate: "ship", choice: "ship" }];

describe("a factory that lands through a merge queue", () => {
  it("enters the implementer again with the queue's reason, then lands the reworked change", async () => {
    const { clock, gh, store, agent, executor, taskId } = setup({
      shell: "sh",
      command: 'node "$SCRIPT"',
      exitCodes: { 0: "success", 75: "retry" },
      retry: { intervalSeconds: 60, maxRuns: 10 },
      env: {
        SCRIPT: QUEUE_SCRIPT,
        PULL_REQUEST: "{{outputs.implement.pullRequest}}",
      },
    });
    const at = (minutes: number) =>
      new Date(clock.now + minutes * MINUTE).toISOString();

    // The gate is answered: the pull request is added, and the task waits.
    gh.script([pull(), adds()]);
    const waiting = await drive(executor, taskId, SHIP);
    expect(waiting.outcome.status).toBe("waiting_retry");
    expect(callsOf(gh)).toEqual(["read", "add"]);

    const notes = () =>
      store
        .events(taskId)
        .flatMap((e) =>
          e.type === "command.retry_scheduled" ? [e.payload.note] : [],
        );
    expect(notes()).toEqual([
      "landing: in the merge queue, position 3, queued",
    ]);

    // The queue drops it once: it is added again, with no person and no turn, and the log says so.
    const once = [added(at(0)), removed(at(4), "the merge group failed")];
    const failedTest = checks([
      { __typename: "CheckRun", name: "test", conclusion: "FAILURE" },
    ]);
    gh.script([pull({ events: once }), failedTest, adds()]);
    clock.now += 5 * MINUTE;
    const readded = await executor.run(taskId);
    expect(readded.status, readded.failureReason).toBe("waiting_retry");
    expect(callsOf(gh).slice(-3)).toEqual(["read", "checks", "add"]);
    expect(notes().at(-1)).toBe(
      "landing: in the merge queue again, position 3, queued, after it dropped the pull request once (the merge group failed; failed checks: test)",
    );
    expect(agent.calls).toHaveLength(1);

    // It drops it a second time: the task is at the implementer's gate again, on a second visit.
    const old = [
      ...once,
      added(at(5)),
      removed(at(9), "the merge group failed"),
    ];
    gh.script([pull({ events: old }), failedTest]);
    clock.now += 5 * MINUTE;
    const rejected = await executor.run(taskId);
    expect(rejected.status, rejected.failureReason).toBe("waiting_gate");
    expect(visits(store.events(taskId))).toEqual([
      "implement 1",
      "land 1",
      "implement 2",
    ]);
    const turns = agent.calls.filter((c) => c.meta.stage === "implement");
    expect(turns).toHaveLength(2);
    expect(turns[0]?.prompt).not.toContain("merge group");
    expect(turns[1]?.prompt).toContain("Outputs of stage `land` (visit 1)");
    expect(turns[1]?.prompt).toContain(
      "twice in a row; the last time: the merge group failed; failed checks: test",
    );

    // The rework took a while; the next visit adds it again, and then it merges.
    clock.now += 30 * MINUTE;
    gh.script([pull({ events: old }), adds()]);
    const again = await drive(executor, taskId, SHIP);
    expect(again.outcome.status).toBe("waiting_retry");
    expect(callsOf(gh).slice(-2)).toEqual(["read", "add"]);
    gh.script([pull({ state: "MERGED", commit: "d".repeat(40) })]);
    clock.now += 5 * MINUTE;
    const done = await executor.run(taskId);
    expect(done.status, done.failureReason).toBe("completed");
    expect(store.outputs(taskId)["land"]?.outputs).toEqual({
      result: "merged",
      commit: "d".repeat(40),
    });
    expect(visits(store.events(taskId)).slice(-2)).toEqual([
      "implement 2",
      "land 2",
    ]);
  });

  it("gives every run of a visit the time that visit started, whatever the stage's env says", async () => {
    const log = join(ctx.home, "started.log");
    // Each run notes the time it was given; the second run of a visit ends it as "failed".
    const { clock, store, executor, taskId } = setup({
      shell: "sh",
      command:
        'echo "$OFS_VISIT_STARTED_AT" >> "$LOG"; if [ -f again ]; then rm again; ' +
        'printf \'{"result":"failed"}\' > "$OFS_OUTPUTS_FILE"; else touch again; exit 75; fi',
      exitCodes: { 0: "success", 75: "retry" },
      retry: { intervalSeconds: 60, maxRuns: 10 },
      env: { LOG: log, OFS_VISIT_STARTED_AT: "2000-01-01T00:00:00Z" },
    });
    for (let visit = 1; visit <= 2; visit += 1) {
      await drive(executor, taskId, SHIP);
      clock.now += 5 * MINUTE;
      await executor.run(taskId);
      clock.now += 5 * MINUTE;
    }
    const started = store
      .events(taskId)
      .flatMap((e) =>
        e.type === "visit.counted" && e.stage === "land" ? [e.time] : [],
      );
    expect(started).toHaveLength(2);
    expect(started[0]).not.toBe(started[1]);
    expect(readFileSync(log, "utf8").trim().split("\n")).toEqual([
      started[0],
      started[0],
      started[1],
      started[1],
    ]);
  });
});
