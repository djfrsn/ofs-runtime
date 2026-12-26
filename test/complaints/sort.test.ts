// @module-tag ordinary
/**
 * Sorting complaints with a small model (docs/complaints.md, "Sorting"): one row for one problem, the
 * worst first, when the model is asked, and what a bad answer or a stop does.
 */
import { describe, expect, it } from "vitest";
import type { FakeReply } from "../../src/exec/fake-agent.js";
import type { Complaint } from "../../src/exec/events/complaint.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { HarnessError } from "../../src/harness/errors.js";
import { takeComplaintOut } from "../../src/runtime/human.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { present } from "../runtime/helpers.js";
import {
  everyNumber,
  FLAKY,
  GREP,
  HOUR,
  LOG,
  numbersOf,
  problems,
  REFUSED,
  refusedAsOne,
  setup,
  TITLE,
} from "./sort-kit.js";

describe("one row for one problem", () => {
  it("joins three wordings, counts the tasks and keeps each agent's words (AC2)", async () => {
    const s = await setup(refusedAsOne);
    for (const one of REFUSED) s.complain(one);
    expect((await s.list()).groups).toHaveLength(3);
    await s.drain();
    const { groups, sorting } = await s.list();
    expect(groups).toMatchObject([
      {
        title: TITLE,
        kind: { id: "other", label: "Something else" },
        weight: "high",
        reason: "Each costs several turns",
        tasks: 3,
        reports: 3,
      },
    ]);
    expect(groups[0]?.complaints.map(({ what }) => what)).toEqual(
      REFUSED.map(({ what }) => what),
    );
    expect(sorting).toMatchObject({
      waiting: 0,
      cost: { turns: 1, reportedUsd: 0.002 },
      last: { state: "sorted", model: "claude-haiku-5-5" },
    });
    const shown = await s.ofs(["complaints", present(groups[0], "a row").id]);
    for (const { what } of REFUSED) expect(shown.out).toContain(what);
    const printed = (await s.ofs(["complaints"])).out;
    for (const text of [
      "3 reports, 3 tasks",
      "slows the work: high (Each costs several turns)",
      "$0.0020 reported",
    ])
      expect(printed).toContain(text);
  });

  it("asks one short turn without tools, in no task's cost or state", async () => {
    const s = await setup(refusedAsOne);
    const id = s.complain(GREP);
    await s.drain();
    expect(s.asked[0]?.worker).toMatchObject({
      harness: { model: "claude-haiku-5-5" },
      mcpServers: {},
      secrets: [],
    });
    const kinds = s.store
      .eventsOf(id, ["turn.completed"])
      .map(({ payload }) => payload.kind);
    expect(kinds).not.toContain("sort");
    const events = s.store.events(id);
    const without = events.filter(({ type }) => !type.startsWith("complaint."));
    expect(rebuildTaskState(events)).toEqual(rebuildTaskState(without));
    expect((await s.ofs(["verify", id])).code).toBe(0);
    expect((await s.ofs(["log", id])).out).toContain("complaints sorted");
  });

  it("puts two kinds in two rows, and one without a kind with either", async () => {
    const s = await setup(refusedAsOne);
    s.complain({ ...GREP, kind: "command-refused" }, LOG);
    s.complain(FLAKY);
    await s.drain();
    const { groups } = await s.list();
    const rows = groups.map(({ kind, reports }) => [kind.id, reports]);
    expect(rows).toHaveLength(2);
    expect(rows.map(([kind]) => kind).toSorted()).toEqual([
      "command-refused",
      "slow-or-flaky-test",
    ]);
  });

  it("lets a person take one out, where no sorting puts it back", async () => {
    const s = await setup(refusedAsOne);
    for (const one of REFUSED) s.complain(one);
    await s.drain();
    const { id, complaints } = await s.titled(TITLE);
    const out = present(complaints[1], "a complaint").eventId;
    const done = await takeComplaintOut(s.runtime, out);
    expect(done).toMatchObject({ from: id, changed: true });
    expect((await takeComplaintOut(s.runtime, out)).changed).toBe(false);
    s.answer((turn) =>
      problems({
        group: id,
        slows: "low",
        reason: "Rare",
        complaints: everyNumber(turn),
      }),
    );
    s.pass(HOUR);
    s.complain({ ...GREP, what: "One more was refused" });
    await s.drain();
    const { groups } = await s.list();
    const rows = groups.map((group) => [group.id, group.reports]);
    expect(rows).toEqual(
      expect.arrayContaining([
        [id, 3],
        [done.group, 1],
      ]),
    );
    expect((await s.ofs(["complaints", "take-out", "e-none"])).code).toBe(2);
    const again = await s.ofs(["complaints", "take-out", out]);
    expect(again.out).toContain("is alone in");
  });
});

/** A complaint that holds this word, in wording `n`. */
const of = (word: string, n = 0): Complaint => ({
  ...GREP,
  what: `The ${word} thing${" again".repeat(n)}`,
});

describe("the order", () => {
  it("is by weight, then by the tasks counted, then by the newest (AC3)", async () => {
    const s = await setup((turn) =>
      problems(
        ...["minor", "wide", "worst", "narrow"].map((word) => ({
          title: word,
          slows: { minor: "low", worst: "high" }[word] ?? "medium",
          // The number of tasks is not asked of the model: what it says of it changes nothing.
          reason: "Met by 99 tasks",
          tasks: 99,
          complaints: numbersOf(turn, `${word} thing`),
        })),
      ),
    );
    s.complain(of("worst"));
    s.complain(of("wide"), of("wide", 1));
    s.complain(of("wide", 2));
    s.complain(of("minor"));
    s.complain(of("minor", 1));
    s.complain(of("minor", 2));
    s.complain(of("narrow"));
    await s.drain();
    const { groups } = await s.list();
    expect(groups.map(({ title, tasks }) => [title, tasks])).toEqual([
      ["worst", 1],
      ["wide", 2],
      ["narrow", 1],
      ["minor", 3],
    ]);
    for (const { reason } of groups) expect(reason).toBe("Met by 99 tasks");
  });
});

describe("when the model is asked", () => {
  it("is never without a new complaint, and once an hour for a hundred (AC4)", async () => {
    const s = await setup(refusedAsOne);
    await s.drain();
    expect(s.asked).toHaveLength(0);
    s.complain(GREP);
    await s.drain();
    expect(s.asked).toHaveLength(1);
    s.pass(50 * HOUR);
    await s.drain();
    expect(s.asked).toHaveLength(1);

    s.complain(LOG);
    await s.drain();
    expect(s.asked).toHaveLength(2);
    // A hundred of four tasks: what is asked for goes by the complaints, not by the tasks.
    for (const word of ["Thing", "Other", "Third", "Last"])
      s.complain(
        ...Array.from({ length: 25 }, (_, i) => ({
          ...GREP,
          what: `${word} ${"x".repeat(i + 1)}`,
        })),
      );
    await s.drain();
    expect(s.asked).toHaveLength(2);
    expect((await s.list()).sorting.waiting).toBe(100);
    s.pass(HOUR);
    await s.drain();
    expect(s.asked).toHaveLength(3);
    expect(everyNumber(present(s.asked[2], "a turn"))).toHaveLength(100);
    expect((await s.list()).sorting).toMatchObject({
      waiting: 0,
      cost: { turns: 3, reportedUsd: 0.006 },
    });
  }, 60_000);

  it("is again after an hour when the runner was stopped in it, with what was left", async () => {
    const stop = new AbortController();
    const s = await setup(async ({ signal }) => {
      stop.abort();
      await new Promise((resolve) => {
        if (signal?.aborted === true) resolve(undefined);
        signal?.addEventListener("abort", resolve);
      });
      throw new Error("stopped");
    });
    s.complain(GREP);
    await runStartLoop(s.runtime, { signal: stop.signal });
    expect(s.events()).toContain("complaint.sort_started");
    expect(s.events()).not.toContain("complaint.sort_failed");
    expect((await s.list()).sorting.last?.state).toBe("unfinished");
    s.answer(refusedAsOne);
    await s.drain();
    expect(s.asked).toHaveLength(1);
    s.pass(HOUR);
    await s.drain();
    expect(s.asked).toHaveLength(2);
    expect((await s.titled(TITLE)).tasks).toBe(1);
  });
});

describe("a model that cannot be used or answers badly", () => {
  it("leaves the list with its kinds and counts, and no task failed (AC5)", async () => {
    const s = await setup(() => {
      throw new HarnessError("auth-required", "claude-code", "not signed in");
    });
    s.complain(FLAKY);
    const id = s.complain({ ...FLAKY, what: "test/cart.test.ts is slow" });
    expect((await s.drain()).errors).toBe(0);
    expect(s.store.getTask(id)?.status).toBe("waiting_gate");
    const { groups, sorting } = await s.list();
    expect(groups).toMatchObject([
      {
        title: "test/cart.test.ts",
        kind: { id: "slow-or-flaky-test" },
        tasks: 2,
      },
    ]);
    expect(sorting.last).toMatchObject({
      state: "failed",
      reason: "not signed in",
    });
    // What it cost is not known, and the totals say so.
    expect(sorting.cost).toMatchObject({ turns: 1, notReported: 1 });
    // Nothing new: it is not asked about the same again.
    s.pass(5 * HOUR);
    await s.drain();
    expect(s.asked).toHaveLength(1);
    s.complain(GREP);
    await s.drain();
    expect(s.asked).toHaveLength(2);
    expect(everyNumber(present(s.asked[1], "a turn"))).toHaveLength(3);
  });

  it("uses the workers' own model when the account does not have the small one", async () => {
    const s = await setup((turn) => {
      if (turn.worker.harness.model !== "test-model")
        throw new HarnessError("config", "claude-code", "no such model");
      return refusedAsOne(turn);
    });
    s.complain(GREP);
    await s.drain();
    expect((await s.list()).sorting.last).toMatchObject({
      state: "sorted",
      model: "test-model",
    });
  });

  it("says in the log how many of the complaints it was given were placed", async () => {
    const s = await setup((turn) =>
      problems({
        title: TITLE,
        slows: "low",
        reason: "Rare",
        complaints: numbersOf(turn, LOG.what),
      }),
    );
    s.complain(GREP);
    s.complain(LOG);
    await s.drain();
    expect(s.lines).toContainEqual(expect.stringMatching(/: 1 of 2 sorted$/));
  });

  const one = { title: "A", slows: "low", reason: "B", complaints: [1] };
  it.each<[string, FakeReply]>([
    ["no block", { raw: "They are all the same." }],
    ["another form", problems({ ...one, slows: "terrible" })],
    ["a group that is not there", problems({ ...one, group: "c-00000000" })],
    ["a complaint that is not there", problems({ ...one, complaints: [2] })],
    ["a complaint twice", problems(one, { ...one, title: "C" })],
    ["no title", problems({ ...one, title: " " })],
    ["a turn that was cut", { ...problems(one), stopReason: "max_tokens" }],
  ])("drops the whole answer: %s", async (_, bad) => {
    const s = await setup(() => bad);
    s.complain(GREP);
    const before = (await s.list()).groups;
    await s.drain();
    const after = await s.list();
    expect(after.groups).toEqual(before);
    expect(after.sorting).toMatchObject({
      waiting: 1,
      cost: { turns: 1 },
      last: { state: "failed" },
    });
    expect(s.asked).toHaveLength(1);
  });
});
