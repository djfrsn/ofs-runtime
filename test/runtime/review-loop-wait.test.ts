/**
 * The wait of `examples/review-loop-factory` (docs/review-loop.md): what it does when the pull
 * request is merged or closed while the task waits, and that a wait recorded by one process is
 * picked up by the next one at the time the log holds — a restart of the runtime in the middle of
 * a wait.
 */
import { describe, expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { Store } from "../../src/exec/store.js";
import { openRuntime, type RuntimeOptions } from "../../src/runtime/runtime.js";
import { createsPr, noPrThen } from "../helpers/fake-gh.js";
import {
  logOf,
  PR_NUMBER,
  PR_URL,
  reviewOutputs,
  reviewState,
  setupLoop,
} from "../helpers/review-loop.js";
import { cli, present, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();

/** The reason the task failed with. */
function failure(events: readonly OfsEvent[]): string {
  const failed = present(
    events.find((e) => e.type === "task.failed"),
    "task.failed",
  );
  return failed.type === "task.failed" ? failed.payload.reason : "";
}

/** What every run of the stage's command printed, read from the blobs the log points at. */
function commandOutput(home: string, factory: string, taskId: string): string {
  const store = Store.open(
    { name: "review-loop-factory", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return store
      .events(taskId)
      .flatMap((e) =>
        e.type === "command.ended" && e.payload.output !== undefined
          ? [store.readText(e.payload.output)]
          : [],
      )
      .join("\n");
  } finally {
    store.close();
  }
}

describe("the wait of examples/review-loop-factory", () => {
  it("fails the task when the pull request is merged or closed while it waits", async () => {
    // Both states in one home: the first task meets a merged pull request, the second a closed
    // one, and the fake `gh` is scripted again in between.
    const s = await setupLoop(temp, {
      replies: [
        ...noPrThen(PR_NUMBER, PR_URL),
        createsPr(PR_URL),
        reviewState("OPEN NONE", { once: true }),
        reviewState("MERGED NONE"),
      ],
    });
    try {
      for (const state of ["MERGED", "CLOSED"] as const) {
        if (state === "CLOSED") {
          s.gh.script([
            ...noPrThen(PR_NUMBER, PR_URL),
            createsPr(PR_URL),
            reviewState("OPEN NONE", { once: true }),
            reviewState("CLOSED NONE"),
          ]);
        }
        const run = await cli(["run", `Add a greeting (${state}).`], s.opts);
        expect(run.code).not.toBe(0);
        const taskId = taskIdFrom(run.out);
        const events = logOf(s.home, s.factory, taskId);
        // The waiting ends: the command exits 70, which the factory maps to `fail`.
        const reason = failure(events);
        expect(reason, state).toContain("wait_for_review");
        expect(reason, state).toContain("70");
        expect(commandOutput(s.home, s.factory, taskId)).toContain(
          `the pull request is not open any more (${state} NONE)`,
        );
        // The pull request was delivered and is left where it is: nothing was pushed again.
        expect(
          events.filter((e) => e.type === "deliver.pull_request"),
          state,
        ).toHaveLength(1);
        expect(
          events.filter((e) => e.type === "command.started"),
          state,
        ).toHaveLength(2);
      }
    } finally {
      s.clock.stop();
    }
    // Two tasks, each with a delivery and a wait: the limit finds a test that hangs, it does not
    // measure that (see vitest.config.ts).
  }, 120_000);

  it("is picked up by the next process at the time the log holds", async () => {
    const s = await setupLoop(temp, {
      replies: [
        ...noPrThen(PR_NUMBER, PR_URL),
        createsPr(PR_URL),
        reviewState("OPEN NONE", { once: true }),
        reviewState("OPEN APPROVED"),
        reviewOutputs("approved", ""),
      ],
    });
    // This test moves time by hand: a process that stops while a task waits, and another that
    // starts in the middle of that wait.
    s.clock.stop();
    const queued = await cli(["run", "Add a greeting.", "--detach"], s.opts);
    const taskId = taskIdFrom(queued.out);
    const clock = { now: 1_700_000_000_000 };
    const options: RuntimeOptions = {
      env: { ...s.gh.env, OFS_HOME: s.home },
      driverFactory: present(s.opts.driverFactory, "the scripted driver"),
      now: () => clock.now,
      cwd: s.checkout,
      pollMs: 2,
    };

    // The first process runs the task up to the wait and stops there.
    const first = openRuntime(options);
    let due = 0;
    try {
      const entry = first.factory("review-loop-factory");
      const used = await first.use(entry);
      const result = await used.build.executor.run(taskId);
      expect(result.status).toBe("waiting_retry");
      due = used.build.store.getTask(taskId)?.retryDueAt ?? 0;
      expect(due).toBe(clock.now + 300_000);
      await used.done();
    } finally {
      await first.close();
    }

    // A second process, two of the five minutes in: it reads the due time from the task's log,
    // so nothing runs yet and the time does not start again from its own start.
    const second = openRuntime(options);
    try {
      const entry = second.factory("review-loop-factory");
      clock.now += 120_000;
      const build = (await second.use(entry)).build;
      expect((await build.executor.run(taskId)).status).toBe("waiting_retry");
      expect(build.store.getTask(taskId)?.retryDueAt).toBe(due);
      // At the recorded time the command runs, and this run carries the task to its end.
      clock.now = due;
      const done = await build.executor.run(taskId);
      expect(done.failureReason).toBeUndefined();
      expect(done.status).toBe("completed");
    } finally {
      await second.close();
    }

    const events = logOf(s.home, s.factory, taskId);
    expect(events.filter((e) => e.type === "command.started")).toHaveLength(2);
    expect(
      events.filter((e) => e.type === "command.retry_scheduled"),
    ).toHaveLength(1);
    // The task ran under two processes and its rows still say what its log says.
    const verified = await cli(["verify", taskId], {
      home: s.home,
      cwd: s.checkout,
    });
    expect(verified.out, verified.err).toContain("consistent");
    // Two runtime processes over one task, as above.
  }, 120_000);
});
