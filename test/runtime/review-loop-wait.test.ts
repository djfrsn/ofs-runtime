/**
 * The wait of `examples/review-loop-factory` (docs/review-loop.md) inside a task: what it does
 * when `gh` fails, when the request for changes is on an earlier commit, and when the pull request
 * is merged while the task waits; and that a wait recorded by one process is picked up by the next
 * one at the time the log holds — a restart of the runtime in the middle of a wait. Every case of
 * the decision itself is in `review-loop-decide.test.ts`.
 */
import { describe, expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { Store } from "../../src/exec/store.js";
import { openRuntime, type RuntimeOptions } from "../../src/runtime/runtime.js";
import { createsPr, noPrThen } from "../helpers/fake-gh.js";
import {
  APPROVED,
  EARLIER,
  logOf,
  outputsOf,
  PR_NUMBER,
  PR_URL,
  reviewState,
  setupLoop,
} from "../helpers/review-loop.js";
import { BESIDE } from "../helpers/beside.js";
import { cli, personEnv, present, taskIdFrom, useTemp } from "./helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");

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

describe("the wait of examples/review-loop-factory", BESIDE, () => {
  it("runs again after a failed gh call and a stale request for changes, and fails the task when the pull request is merged without an approval", async () => {
    const s = await setupLoop(temp, {
      replies: [
        ...noPrThen(PR_NUMBER, PR_URL),
        createsPr(PR_URL),
        // `gh` cannot be asked: no answer yet.
        {
          match: ["api", "graphql"],
          stderr: "error connecting to api.github.com\n",
          exitCode: 1,
          once: true,
        },
        // Changes were requested, but on a commit before the delivered one: GitHub keeps that
        // decision after a push, and it is not a review of what was delivered.
        reviewState(
          {
            decision: "CHANGES_REQUESTED",
            reviews: [{ state: "CHANGES_REQUESTED", commit: EARLIER }],
          },
          { once: true },
        ),
        reviewState({ state: "MERGED", decision: "CHANGES_REQUESTED" }),
      ],
    });
    let taskId = "";
    try {
      const run = await cli(["run", "Add a greeting."], s.opts);
      expect(run.code).not.toBe(0);
      taskId = taskIdFrom(run.out);
    } finally {
      s.clock.stop();
    }
    const events = logOf(s.home, s.factory, taskId);
    // Two runs asked for another, and the third ended the waiting: the command exits 70, which
    // the factory maps to `fail`.
    expect(
      events.flatMap((e) =>
        e.type === "command.ended"
          ? [`${String(e.payload.exitCode)} ${e.payload.result}`]
          : [],
      ),
    ).toEqual(["71 retry", "75 retry", "70 fail"]);
    const reason = failure(events);
    expect(reason).toContain("wait_for_review");
    expect(reason).toContain("70");
    const printed = commandOutput(s.home, s.factory, taskId);
    expect(printed).toContain(
      "the changes were requested on an earlier commit",
    );
    expect(printed).toContain(
      "the pull request is not open any more (MERGED, review decision CHANGES_REQUESTED)",
    );
    // The pull request was delivered and is left where it is: nothing was pushed again, and no
    // stage planned a fix from a review of an earlier commit.
    expect(
      events.filter((e) => e.type === "deliver.pull_request"),
    ).toHaveLength(1);
    expect(events.some((e) => e.stage === "plan_fix")).toBe(false);
  });

  it("ends the task as approved when the pull request was approved and merged between two runs", async () => {
    const s = await setupLoop(temp, {
      replies: [
        ...noPrThen(PR_NUMBER, PR_URL),
        createsPr(PR_URL),
        reviewState({ decision: "REVIEW_REQUIRED" }, { once: true }),
        reviewState({ ...APPROVED, state: "MERGED" }),
      ],
    });
    let taskId = "";
    try {
      const run = await cli(["run", "Add a greeting."], s.opts);
      expect(run.out, run.err).toContain("completed");
      taskId = taskIdFrom(run.out);
    } finally {
      s.clock.stop();
    }
    const events = logOf(s.home, s.factory, taskId);
    expect(outputsOf(events, "wait_for_review")).toEqual({
      state: "approved",
      comments: "",
    });
    expect(events.some((e) => e.type === "task.failed")).toBe(false);
  });
});

describe(
  "the wait of examples/review-loop-factory, across a restart",
  BESIDE,
  () => {
    it("is picked up by the next process at the time the log holds", async () => {
      const s = await setupLoop(temp, {
        replies: [
          ...noPrThen(PR_NUMBER, PR_URL),
          createsPr(PR_URL),
          reviewState({ decision: "REVIEW_REQUIRED" }, { once: true }),
          reviewState(APPROVED),
        ],
      });
      // This test moves time by hand: a process that stops while a task waits, and another that
      // starts in the middle of that wait.
      s.clock.stop();
      const queued = await cli(["run", "Add a greeting.", "--detach"], s.opts);
      const taskId = taskIdFrom(queued.out);
      const clock = { now: 1_700_000_000_000 };
      const options: RuntimeOptions = {
        // The environment a person's shell gives the runtime, as `cli` passes it: the commands the
        // runtime starts get their cleaned environment from it, and on Windows a program started
        // without the system's own variables does not run.
        env: personEnv({ ...s.gh.env, OFS_HOME: s.home }),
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
        expect(result.failureReason).toBeUndefined();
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
      expect(events.filter((e) => e.type === "command.started")).toHaveLength(
        2,
      );
      expect(
        events.filter((e) => e.type === "command.retry_scheduled"),
      ).toHaveLength(1);
      // The task ran under two processes and its rows still say what its log says.
      const verified = await cli(["verify", taskId], {
        home: s.home,
        cwd: s.checkout,
      });
      expect(verified.out, verified.err).toContain("consistent");
    });
  },
);
