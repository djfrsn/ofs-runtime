/**
 * What `workUnchanged` in an edge's `x-ofs.when` reads from a task's log (docs/execution.md): the
 * commit of the last visit after which the stage was left with the same value. And what the
 * runtime does with such an edge when the task has no commit, or the condition is malformed.
 * The whole loop, over real commits, is `test/runtime/stuck-review.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { edgeCondition } from "../../src/exec/edge-when.js";
import { sameWorkSince } from "../../src/exec/edge-output.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject } from "../../src/model/types.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** One visit of `review`: its verdict, the commit it ended at, and whether an edge was taken. */
type Visit = [verdict: string, commit: string | null, left?: "stayed"];

/** The answer of `sameWorkSince` after these visits; the last one is about to be left. */
function since(visits: Visit[]) {
  const envelope = {
    schemaVersion: 1 as const,
    id: "e-aaaaaaaaaa",
    seq: 1,
    time: "2026-01-01T00:00:00.000Z",
    factoryId: "work-00000000",
    taskId: "t-aaaaaa",
    runId: "t-aaaaaa/root",
    stage: "review",
  };
  const events = visits.flatMap(([verdict, headCommit, left], i) => {
    const visit = i + 1;
    const accepted = {
      ...envelope,
      type: "output.accepted" as const,
      payload: { visit, attempt: 1, outputs: { verdict } },
    };
    const ended = {
      ...envelope,
      type: "stage.ended" as const,
      payload: { visit, headCommit },
    };
    const chosen = {
      ...envelope,
      type: "edge.chosen" as const,
      payload: {
        scope: "root",
        from: "review",
        to: "implement",
        how: "output" as const,
        options: [],
        kickback: false,
      },
    };
    const leaves = i < visits.length - 1 && left === undefined;
    return leaves ? [accepted, ended, chosen] : [accepted, ended];
  });
  return sameWorkSince(events, "review", "verdict");
}

describe("sameWorkSince", () => {
  it.each<{ name: string; visits: Visit[]; visit: number | undefined }>([
    { name: "a first ask", visits: [["changes", "a"]], visit: undefined },
    {
      name: "the same value at the same commit",
      visits: [
        ["changes", "a"],
        ["changes", "a"],
      ],
      visit: 1,
    },
    {
      name: "the same value at another commit",
      visits: [
        ["changes", "a"],
        ["changes", "b"],
      ],
      visit: undefined,
    },
    {
      name: "another value at the same commit",
      visits: [
        ["changes", "a"],
        ["approved", "a"],
      ],
      visit: undefined,
    },
    {
      name: "the same value with another one between the two",
      visits: [
        ["changes", "a"],
        ["approved", "a"],
        ["changes", "a"],
      ],
      visit: 1,
    },
    {
      name: "only the last time counts, not an older commit come back to",
      visits: [
        ["changes", "a"],
        ["changes", "b"],
        ["changes", "a"],
      ],
      visit: undefined,
    },
    {
      name: "a visit no edge was taken from: nobody had a turn after it",
      visits: [
        ["changes", "a", "stayed"],
        ["changes", "a"],
      ],
      visit: undefined,
    },
    {
      name: "no commit in the log",
      visits: [
        ["changes", null],
        ["changes", null],
      ],
      visit: undefined,
    },
  ])("$name", ({ visits, visit }) => {
    expect(since(visits)?.visit).toBe(visit);
  });
});

/** `review` asks for changes at every visit; the task has a plain folder and so no commit. */
async function withoutCommit(fallback: boolean) {
  const asks = { output: "verdict", equals: "changes" };
  const factory = makeFactory({
    name: "no-commit",
    root: ctx.home,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "implement",
      stages: {
        implement: { worker: "foreman", x: { maxVisits: 2 }, to: "review" },
        review: {
          worker: "foreman",
          to: [
            {
              to: "end",
              when: "Asked again on the same work.",
              x: { when: { ...asks, workUnchanged: true } },
            },
            ...(fallback
              ? [{ to: "implement", when: "Asked.", x: { when: asks } }]
              : []),
          ],
        },
      },
    },
  });
  const store = Store.open(factory);
  const driver = new FakeAgent(() => reply.done({ verdict: "changes" }), {
    sessions: store.sessions,
  });
  const executor = new Executor({ factory, store, driver });
  return executor.run(executor.createTask("Do it.").id);
}

describe("an edge that asks for unchanged work", () => {
  it("is not taken when the runtime cannot tell: the next edge is, up to the visit limit", async () => {
    expect((await withoutCommit(true)).failureReason).toBe(
      "stage implement would be entered a 3rd time (maxVisits 2)",
    );
  });

  it("is named in the reason when no edge of the list could be followed", async () => {
    expect((await withoutCommit(false)).failureReason).toBe(
      'no edge after review could be followed: review.verdict equals "changes" (saw "changes") with the work unchanged (it is not known to be)',
    );
  });

  it.each<JsonObject>([
    { output: "verdict", equals: "changes", workUnchanged: false },
    { gate: "ship", equals: "rework", workUnchanged: true },
    { output: "verdict", of: "review", equals: "x", workUnchanged: true },
  ])("is refused by the reader too when malformed: %o", (when) => {
    expect(() =>
      edgeCondition({ to: "stuck", ext: { "x-ofs": { when } } }),
    ).toThrow("edge to stuck: x-ofs.when.workUnchanged is true, beside");
  });
});
