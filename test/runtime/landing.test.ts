// @module-tag protection
/**
 * A task that lands its own pull request (docs/delivery.md, "Landing"): after the `ship` answer
 * the command stage `land` waits for the pull request's checks, adds it to the merge queue and
 * ends the task as completed only when the change is on the target branch. What the queue does
 * with it on the way — a conflict git merges, a real conflict, a failed run, a second one — and
 * what a person does meanwhile are each a case here. The scripted agent, a fake `gh` as the forge,
 * a local bare repository as the remote and a clock moved by hand: no network, no model, and
 * every step of a case is a process of its own (`landing-setup.ts`). The cases of one factory take
 * up one task at its answered `ship` gate, each from there as it was (`kept-start.ts`).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, type TestContext } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import type { Json } from "../../src/model/types.js";
import { startAppServer } from "../../src/app/server/server.js";
import { ReadHome } from "../../src/runtime/read.js";
import { BESIDE } from "../helpers/beside.js";
import { git } from "../helpers/delivery.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import {
  added,
  adds,
  callsOf,
  checks,
  pull,
  removed,
} from "../factory/queue-forge.js";
import { z } from "zod";
import { cli, parseJson, present, useTemp } from "./helpers.js";
import { keptStart } from "./kept-start.js";
import {
  MINUTE,
  setup,
  takeUp,
  type Script,
  type Setup,
} from "./landing-setup.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const MERGED = "d".repeat(40);
const FEATURE = (visit: number) => ({
  [`feature${visit}.txt`]: `f ${visit}\n`,
});

/** What each waiting run of `land` said it waits for, in order. */
function notes(events: readonly OfsEvent[]): (string | undefined)[] {
  return events.flatMap((e) =>
    e.type === "command.retry_scheduled" ? [e.payload.note] : [],
  );
}

/** What the runtime noticed that somebody else did (docs/delivery.md). */
const noticed = (events: readonly OfsEvent[]) =>
  events.flatMap((e) => (e.type === "task.intervened" ? [e.payload] : []));

/** The visits the task counted, in order. */
function visits(events: readonly OfsEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "visit.counted" ? [`${e.stage} ${e.payload.visit}`] : [],
  );
}

/** The outputs the newest visit of `land` ended with. */
function landed(events: readonly OfsEvent[]): Json | undefined {
  return events
    .flatMap((e) =>
      e.type === "output.accepted" && e.stage === "land"
        ? [e.payload.outputs]
        : [],
    )
    .at(-1);
}

/** A time `after` minutes from the clock's now, as the forge writes it. */
const at = (s: Setup, after: number) =>
  new Date(s.clock.now + after * MINUTE).toISOString();

/** The task up to its answered `ship` gate. */
async function shipped(s: Setup): Promise<string> {
  const id = await s.start();
  await s.answer("ship");
  return id;
}

/** The task most cases start from, once: its change is a file of its own and `shared.txt`. */
const START = keptStart(temp, async (within) => {
  const s = await setup(within, {
    files: () => ({ ...FEATURE(1), "shared.txt": "ours\n" }),
  });
  const id = await shipped(s);
  return { id, now: s.now() };
});

/** That task as it was then, for one test, with what the implementer does from there on. */
async function atLanding(
  { onTestFinished }: Pick<TestContext, "onTestFinished">,
  script: Script = { files: FEATURE },
): Promise<{ s: Setup; id: string }> {
  const { id, now } = await START(onTestFinished);
  return { s: takeUp(temp, now, script), id };
}

/** Runs the task once a minute, `times` times; the last result. */
async function minutes(s: Setup, id: string, times: number) {
  let result = await s.run(id);
  for (let i = 1; i < times; i += 1) {
    s.clock.now += MINUTE;
    result = await s.run(id);
  }
  return result;
}

describe("a task that lands its pull request", BESIDE, () => {
  it("waits for the checks, adds it to the queue and is completed when the change is on the target branch, saying where it stands on the way", async (context) => {
    const { s, id } = await atLanding(context);
    s.forge([
      pull({ checks: "PENDING", once: true }),
      pull({ checks: "SUCCESS", once: true }),
      adds(),
      pull({ queued: { position: 1, state: "AWAITING_CHECKS" }, once: true }),
      pull({ state: "MERGED", commit: MERGED }),
    ]);
    // Checks running: the task waits, and a person reads what for.
    expect((await s.run(id)).status).toBe("waiting_retry");
    expect(await s.show(id)).toContain("waiting: landing: checks running\n");
    expect(await s.tasks()).toContain("  waiting: landing: checks running\n");
    expect(
      parseJson(z.object({ waiting: z.string() }), await s.record(id)).waiting,
    ).toBe("landing: checks running");
    // Before the minute is over nothing is asked of the forge.
    const asked = callsOf(s.gh).length;
    expect((await s.run(id)).status).toBe("waiting_retry");
    expect(callsOf(s.gh)).toHaveLength(asked);
    s.clock.now += MINUTE;
    expect((await minutes(s, id, 2)).status).toBe("waiting_retry");
    expect(await s.show(id)).toContain(
      "waiting: landing: in the merge queue, position 1, checks running\n",
    );
    s.clock.now += MINUTE;
    const done = await s.run(id);
    expect(done.status, done.failureReason).toBe("completed");
    const events = s.events(id);
    expect(notes(events)).toEqual([
      "landing: checks running",
      "landing: in the merge queue, position 3, queued",
      "landing: in the merge queue, position 1, checks running",
    ]);
    expect(landed(events)).toMatchObject({ result: "merged", commit: MERGED });
    // The runtime put it in the queue, so the merge is nobody else's.
    expect(noticed(events)).toEqual([]);
    // No turn was made for the landing: the last one is the note of `ship`.
    expect(s.turns()).toEqual(["implement", "review", "deliver", "ship"]);
    expect(await s.show(id)).not.toContain("waiting:");
  });

  it("takes in a target git merges, runs the gate again and adds it again, with no person and no turn", async (context) => {
    const { s, id } = await atLanding(context);
    s.forge([pull(), adds()]);
    expect((await s.run(id)).status).toBe("waiting_retry");
    // Another pull request merged first, and the queue dropped this one for the conflict.
    const target = s.moveMain({ "other.txt": "theirs\n" });
    const drop = [added(at(s, 0)), removed(at(s, 1), "conflict")];
    s.forge([
      pull({
        mergeable: "CONFLICTING",
        base: target,
        events: drop,
        once: true,
      }),
      pull({ checks: "PENDING", merge: true, events: drop, once: true }),
      pull({ checks: "SUCCESS", merge: true, events: drop, once: true }),
      adds(),
      pull({ state: "MERGED", commit: MERGED }),
    ]);
    s.clock.now += 2 * MINUTE;
    const done = await minutes(s, id, 4);
    expect(done.status, done.failureReason).toBe("completed");
    const events = s.events(id);
    expect(visits(events)).toEqual([
      "implement 1",
      "review 1",
      "deliver 1",
      "ship 1",
      "land 1",
      "deliver 2",
      "land 2",
    ]);
    const sync = events.findLast((e) => e.type === "deliver.synced");
    expect(sync?.payload).toMatchObject({ outcome: "merged", target });
    // The gate ran again on the merge, and that merge was pushed.
    const merge = present(
      sync?.type === "deliver.synced" ? sync.payload.merged : undefined,
      "the merge",
    );
    expect(
      events
        .flatMap((e) =>
          e.type === "check.ran" && e.stage === "deliver"
            ? [e.payload.checkedCommit]
            : [],
        )
        .at(-1),
    ).toBe(merge);
    expect(git(s.remote, "rev-parse", "refs/heads/ofs/" + id)).toBe(merge);
    // The second delivery kept the words of the first, and nobody was asked again.
    expect(s.turns()).toEqual(["implement", "review", "deliver", "ship"]);
    expect(events.filter((e) => e.type === "gate.opened")).toHaveLength(1);
    expect(notes(events).slice(-2)).toEqual([
      "landing: took in main, checks running again",
      "landing: in the merge queue, position 3, queued",
    ]);
  });
});

describe("a landing the queue does not take", BESIDE, () => {
  it("sends a real conflict back to the implementer, counted, then through the review to the landing again", async (context) => {
    const { s, id } = await atLanding(context, {
      files: () => ({}),
      implement: {
        2: (cwd, prompt) => {
          const sha = present(
            /git merge ([0-9a-f]{40})/.exec(prompt)?.[1],
            "the commit in the repair",
          );
          expect(() => git(cwd, "merge", "-q", "--no-edit", sha)).toThrow();
          writeFileSync(join(cwd, "shared.txt"), "ours and theirs\n");
        },
      },
    });
    s.forge([pull(), adds()]);
    expect((await s.run(id)).status).toBe("waiting_retry");
    const target = s.moveMain({ "shared.txt": "theirs\n" });
    const drop = [added(at(s, 0)), removed(at(s, 1), "conflict")];
    s.forge([
      pull({
        mergeable: "CONFLICTING",
        base: target,
        events: drop,
        once: true,
      }),
      pull({ events: drop, once: true }),
      adds(),
      pull({ state: "MERGED", commit: MERGED }),
    ]);
    s.clock.now += 2 * MINUTE;
    const done = await minutes(s, id, 3);
    expect(done.status, done.failureReason).toBe("completed");
    const events = s.events(id);
    expect(visits(events)).toEqual([
      "implement 1",
      "review 1",
      "deliver 1",
      "ship 1",
      "land 1",
      "deliver 2",
      "implement 2",
      "review 2",
      "deliver 3",
      "land 2",
    ]);
    // The worker's merge, the runtime's commit of it and its queueing are the task's own.
    expect(noticed(events)).toEqual([]);
    const repair = s.turns().lastIndexOf("implement");
    expect(s.turns().slice(repair)).toEqual(["implement", "review", "deliver"]);
    expect(events.filter((e) => e.type === "gate.opened")).toHaveLength(1);
  });

  it("adds it once more after a failed run of the queue, and asks a person with the failed checks after the second", async (context) => {
    const { s, id } = await atLanding(context);
    s.forge([pull(), adds()]);
    expect((await s.run(id)).status).toBe("waiting_retry");
    const once = [added(at(s, 0)), removed(at(s, 3), "failed checks")];
    const failing = checks([
      { __typename: "CheckRun", name: "test-windows", conclusion: "FAILURE" },
    ]);
    s.forge([pull({ events: once }), failing, adds()]);
    s.clock.now += 4 * MINUTE;
    expect((await s.run(id)).status).toBe("waiting_retry");
    expect(await s.show(id)).toContain(
      "waiting: landing: in the merge queue again, position 3, queued, after it dropped the pull request once (failed checks; failed checks: test-windows)",
    );
    const twice = [
      ...once,
      added(at(s, 0)),
      removed(at(s, 3), "failed checks"),
    ];
    s.forge([pull({ events: twice }), failing]);
    s.clock.now += 4 * MINUTE;
    const asked = await s.run(id);
    expect(asked.status, asked.failureReason).toBe("waiting_gate");
    const events = s.events(id);
    expect(visits(events).slice(-2)).toEqual(["land 1", "ship 2"]);
    expect(landed(events)).toMatchObject({
      result: "failed",
      reason: expect.stringContaining(
        "twice in a row; the last time: failed checks; failed checks: test-windows",
      ),
    });
    // The person says to try again: it lands.
    await s.answer("ship");
    s.forge([pull({ state: "MERGED", commit: MERGED })]);
    const done = await s.run(id);
    expect(done.status, done.failureReason).toBe("completed");
    // Both answers sent the task on to the landing: the second is no kickback, though the task
    // had been in `land` before (1003).
    expect(
      s
        .events(id)
        .flatMap((e) =>
          e.type === "edge.chosen" && e.payload.from === "ship"
            ? [[e.payload.to, e.payload.kickback, e.payload.afterGates]]
            : [],
        ),
    ).toEqual([
      ["land", false, ["ship/ship"]],
      ["land", false, ["ship/ship"]],
    ]);
  });
});

describe(
  "a landing a person takes part in, or a factory declares otherwise",
  BESIDE,
  () => {
    it("is completed when a person merged the pull request by hand meanwhile", async (context) => {
      const { s, id } = await atLanding(context);
      s.forge([
        pull({ checks: "PENDING", once: true }),
        pull({ state: "MERGED", commit: MERGED }),
      ]);
      const done = await minutes(s, id, 2);
      expect(done.status, done.failureReason).toBe("completed");
      expect(callsOf(s.gh)).not.toContain("add");
      expect(landed(s.events(id))).toMatchObject({
        result: "merged",
        commit: MERGED,
      });
      expect(noticed(s.events(id))).toMatchObject([
        { kind: "merge", by: "runtime", noticed: { commit: MERGED } },
      ]);
    });

    it("fails, and says so, when the pull request was closed without being merged", async (context) => {
      const { s, id } = await atLanding(context);
      s.forge([pull({ state: "CLOSED" })]);
      const closed = await s.run(id);
      expect(closed.status).toBe("failed");
      // The reason is the script's own sentence, where a person reads the task.
      expect(await s.show(id)).toMatch(
        /status: failed \(stage land: .*closed without being merged; reopen it and run ofs retry/,
      );
      // Reopened and retried: the command runs again and reads the forge anew.
      s.forge([pull({ state: "MERGED", commit: MERGED })]);
      const retried = await s.retry(id);
      expect(retried.status, retried.failureReason).toBe("completed");
    });

    it("asks a person at the visit limit of the landing instead of going round again", async () => {
      const s = await setup(temp, { files: FEATURE }, { maxVisits: 1 });
      const id = await shipped(s);
      const target = s.moveMain({ "other.txt": "theirs\n" });
      s.forge([pull({ mergeable: "CONFLICTING", base: target })]);
      const held = await s.run(id);
      expect(held.status, held.failureReason).toBe("waiting_gate");
      const opened = s.events(id).findLast((e) => e.type === "gate.opened");
      expect(opened?.payload).toMatchObject({ gate: "visit-limit" });
      expect(visits(s.events(id)).slice(-2)).toEqual(["land 1", "deliver 2"]);
    });

    it("goes round again at that limit when the way back says that the target moved", async () => {
      const landing = { maxVisits: 1, targetMoved: true } as const;
      const s = await setup(temp, { files: FEATURE }, landing);
      const id = await shipped(s);
      const base = s.moveMain({ "other.txt": "theirs\n" });
      s.forge([
        pull({ mergeable: "CONFLICTING", base, once: true }),
        pull({ state: "MERGED", commit: MERGED }),
      ]);
      const done = await s.run(id);
      expect(done.status, done.failureReason).toBe("completed");
      const events = s.events(id);
      expect(visits(events).slice(-3)).toEqual([
        "land 1",
        "deliver 2",
        "land 2",
      ]);
      expect(events.filter((e) => e.type === "gate.opened")).toHaveLength(1);
    });

    it("is sent by the control room's server with what it waits for, in its row and in its read", async (context) => {
      const { s, id } = await atLanding(context);
      s.forge([pull({ checks: "PENDING" })]);
      expect((await s.run(id)).status).toBe("waiting_retry");
      const home = new ReadHome({ env: { ...process.env, OFS_HOME: s.home } });
      const server = await startAppServer({
        home,
        port: 0,
        webRoot: PAGE_ROOT,
      });
      try {
        const read = await json<{ task: { waiting?: string } }>(
          server.port,
          `/api/task/${id}`,
        );
        expect(read.task.waiting).toBe("landing: checks running");
        const list = await json<{ tasks: { id: string; waiting?: string }[] }>(
          server.port,
          "/api/tasks",
        );
        expect(list.tasks.find((t) => t.id === id)?.waiting).toBe(
          "landing: checks running",
        );
      } finally {
        await server.close();
        home.close();
      }
    });

    it("is completed with the pull request open after one step when the factory declares completed as delivered", async () => {
      const s = await setup(
        temp,
        { files: FEATURE },
        { complete: "delivered" },
      );
      const id = await shipped(s);
      s.forge([pull(), adds()]);
      const done = await s.run(id);
      expect(done.status, done.failureReason).toBe("completed");
      expect(landed(s.events(id))).toMatchObject({
        result: "delivered",
        landing: "landing: in the merge queue, position 3, queued",
      });
    });

    it("is completed at the answer, and asks the forge nothing, in a factory that declares no landing", async () => {
      const s = await setup(temp, { files: FEATURE }, { none: true });
      const id = await shipped(s);
      const done = await s.run(id);
      expect(done.status, done.failureReason).toBe("completed");
      expect(callsOf(s.gh)).not.toContain("read");
      expect(notes(s.events(id))).toEqual([]);
    });
  },
);

describe("this repository's own factory", BESIDE, () => {
  it("is valid with the landing wired in behind the ship gate", async () => {
    const factory = fileURLToPath(new URL("../../factory", import.meta.url));
    const home = temp("home");
    const result = await cli(["validate", factory], { home });
    expect(result.code, result.out + result.err).toBe(0);
  });
});
