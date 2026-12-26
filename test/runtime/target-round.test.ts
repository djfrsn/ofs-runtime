/**
 * A delivery that conflicts with its target at a visit limit (docs/execution.md, "What counts
 * toward the limit", and docs/delivery.md): the round is not one the limit counts, up to a bound of
 * its own; past it the stage's gate opens without an answer that accepts. The scripted agent, a
 * fake `gh` and a local bare repository as the remote: no network, no model. A failed check is in
 * `failed-check-limit.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import { logOf, pushed } from "./deliver-sync-setup.js";
import { cli, present, useTemp } from "./helpers.js";
import {
  answer,
  completed,
  conflicting,
  entries,
  failure,
  GATE,
  gatesOf,
  ONCE,
  start,
} from "./target-round-setup.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");

describe("a conflict with the target at the visit limit", BESIDE, () => {
  it.each(["{ maxVisits: 1 }", `{ maxVisits: 1, ${GATE} }`])(
    "is repaired, reviewed and delivered, with every stage at its limit: %s",
    async (implement) => {
      const limits = { ...ONCE, implement };
      const s = await conflicting(temp, [1], { limits });
      const id = await start(s);
      const events = logOf(s, id);
      expect(entries(events)).toEqual([
        "implement 1",
        "review 1",
        "deliver 1",
        "implement 2*",
        "review 2*",
        "deliver 2*",
        "verify 1",
      ]);
      expect(gatesOf(events)).toEqual([]);
      expect(completed(events)).toBe(true);
      expect(pushed(events)).toHaveLength(1);
      const log = await cli(["log", id], s.opts);
      expect(log.out).toContain(
        "visit implement #2 of 1, not counted: the target moved (1 toward the limit)",
      );
      const review = s.drivers
        .calls()
        .findLast((c) => c.meta.stage === "review");
      expect(review?.prompt).toContain(
        "this is entry 2. The limit counts 1 of them: the others were in rounds the target branch caused, or before the task was opened again.",
      );
      expect((await cli(["verify", id], s.opts)).code).toBe(0);
    },
  );

  it("is a round of its own: a review that asks for changes in it starts a counted one", async () => {
    const s = await conflicting(temp, [1], {
      limits: { ...ONCE, implement: `{ maxVisits: 1, ${GATE} }` },
      changesAt: [2],
    });
    const id = await start(s);
    const [gate, ...others] = gatesOf(logOf(s, id));
    expect(others).toEqual([]);
    expect(gate?.stage).toBe("review");
    expect(gate?.payload.answers).toEqual(["accept", "again", "stop"]);
    expect(gate?.payload.visitLimit).toMatchObject({
      from: "review",
      visit: 3,
      towardLimit: 2,
      maxVisits: 1,
      accept: "deliver",
    });
  });
});

describe("conflicts past their own bound", BESIDE, () => {
  const limits = {
    ...ONCE,
    implement: `{ maxVisits: 9, maxTargetRounds: 1, ${GATE} }`,
  };

  it("open the gate with the files, and no answer accepts; `again` is one more round, and the bound stays", async () => {
    const s = await conflicting(temp, [1, 2, 3], { limits });
    const id = await start(s);
    const [gate] = gatesOf(logOf(s, id));
    expect(gate?.stage).toBe("deliver");
    expect(gate?.payload.answers).toEqual(["again", "stop"]);
    expect(gate?.payload.expectedOutputs).toBe("One of again, stop.");
    expect(gate?.payload.prompt).toContain(
      'conflicts in 1 file.\n- "shared.txt"',
    );
    expect(gate?.payload.prompt).not.toContain("- accept:");
    expect(gate?.payload.visitLimit).toMatchObject({
      from: "deliver",
      to: "implement",
      visit: 3,
      towardLimit: 1,
      maxTargetRounds: 1,
      sentBack: { files: ["shared.txt"] },
    });
    expect((await answer(s, "accept")).code).not.toBe(0);
    expect(entries(logOf(s, id))).toHaveLength(6);

    await answer(s, "again");
    const events = logOf(s, id);
    expect(entries(events).slice(6)).toEqual([
      "implement 3*",
      "review 3*",
      "deliver 3*",
    ]);
    const repair = present(
      s.drivers.calls().findLast((c) => c.meta.stage === "implement"),
      "the visit after the answer",
    );
    expect(repair.prompt).toMatch(/git merge [0-9a-f]{40}/);
    // The third conflict asks again, and the answer lets the work through to its delivery.
    expect(gatesOf(events)).toHaveLength(2);
    await answer(s, "again");
    expect(completed(logOf(s, id))).toBe(true);
  });

  it("`stop` fails the task, and a retry asks again", async () => {
    const s = await conflicting(temp, [1, 2], { limits });
    const id = await start(s);
    await answer(s, "stop");
    expect(failure(logOf(s, id))).toBe(
      "stage implement would be entered a 3rd time (maxTargetRounds 1: its target moved again) after the visit-limit gate",
    );
    await cli(["retry", id], s.opts);
    const events = logOf(s, id);
    const [first, second] = gatesOf(events);
    expect(second?.payload.visitLimit).toEqual(first?.payload.visitLimit);
    expect(entries(events)).toHaveLength(6);
    await answer(s, "again");
    expect(completed(logOf(s, id))).toBe(true);
  });

  it("count toward `maxVisits` in a stage without the gate, so it never fails sooner", async () => {
    const s = await conflicting(temp, [1, 2], {
      limits: {
        implement: "{ maxVisits: 2, maxTargetRounds: 1 }",
        review: 2,
        deliver: 2,
      },
    });
    const events = logOf(s, await start(s));
    expect(entries(events).slice(3)).toEqual([
      "implement 2*",
      "review 2*",
      "deliver 2*",
      "implement 3",
      "review 3",
      "deliver 3",
      "verify 1",
    ]);
    expect(completed(events)).toBe(true);
  });
});
