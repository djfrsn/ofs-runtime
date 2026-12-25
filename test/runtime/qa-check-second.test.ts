/**
 * The second step of a check after the merge (docs/review.md, "An agent that checks after the
 * merge"): the agent sees the review and marks what it found; what it answered first stays.
 */
import { describe, expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { writeQa } from "../../src/exec/qa-write.js";
import { present, useTemp } from "./helpers.js";
import {
  BLOCKED,
  checker,
  FOUND,
  isSecond,
  marks,
  qaCheckHome,
  returns,
} from "./qa-check-kit.js";

const temp = useTemp();

describe("the second step (AC4)", () => {
  it("marks the findings and looks for false alarms, on the same check", async () => {
    const h = await qaCheckHome(temp, {
      rules: [
        checker(
          returns(),
          marks(
            [{ finding: 1, review: "noted" }],
            [{ finding: 1, verdict: "false-alarm", shown: "It has a name." }],
          ),
        ),
      ],
    });
    const id = await h.finished();
    const qa = await h.checked(id);
    const written = h.eventsOf(id, "qa.recorded").map((e) => e.payload);
    expect(written).toHaveLength(2);
    expect(written[0]?.compared).toBeUndefined();
    expect(written[0]?.findings[0]?.review).toBeUndefined();
    expect(written[1]).toMatchObject({
      cycle: 1,
      replaces: 1,
      compared: true,
      result: "returned",
      checker: { task: qa },
      reviewed: [
        { what: BLOCKED, verdict: "false-alarm", shown: "It has a name." },
      ],
    });
    expect(written[1]?.findings).toEqual([
      { ...written[0]?.findings[0], review: "noted" },
    ]);
  });

  it("cannot change the result, nor leave a finding out", async () => {
    const answers = [
      returns(),
      reply.done({ result: "accepted", findings: [], marks: [] }),
      marks([]),
      marks([{ finding: 1, review: "blocked" }]),
    ];
    const h = await qaCheckHome(temp, {
      rules: [
        {
          kind: "stage",
          stage: "qa",
          reply: () => present(answers.shift(), "an answer"),
        },
      ],
    });
    const id = await h.finished();
    const qa = await h.checked(id);
    const reasons = h
      .eventsOf(qa, "output.rejected")
      .map((e) => e.payload.reason);
    expect(reasons).toHaveLength(2);
    expect(reasons[0]).toContain("stay as they are");
    expect(reasons[1]).toContain("each of your findings once");
    const [check] = await h.checks(id);
    expect(check.result).toBe("returned");
    expect(check.findings).toMatchObject([
      { what: FOUND.what, review: "blocked" },
    ]);
  });

  it("keeps the first answer when the second is never given, and goes on there after a retry", async () => {
    let bad = true;
    const h = await qaCheckHome(temp, {
      rules: [
        {
          kind: "stage",
          stage: "qa",
          reply: (turn) => {
            if (turn.meta.attempt === 1 && !isSecond(turn)) return returns();
            return bad
              ? reply.raw("no block")
              : marks([{ finding: 1, review: "silent" }]);
          },
        },
      ],
    });
    const id = await h.finished();
    const qa = await h.checked(id);
    expect(h.read((store) => store.getTask(qa)?.status)).toBe("failed");
    const [kept] = await h.checks(id);
    expect(kept.findings[0].review).toBeUndefined();
    bad = false;
    await h.ok("retry", qa);
    await h.ok("start", "--drain");
    expect(h.read((store) => store.getTask(qa)?.status)).toBe("completed");
    const checks = await h.checks(id);
    expect(checks).toHaveLength(1);
    expect(checks[0].findings[0].review).toBe("silent");
    expect(h.eventsOf(qa, "qa.assigned")).toHaveLength(1);
  });

  it("leaves a check alone that somebody corrected meanwhile", async () => {
    let correct: (() => void) | undefined;
    const h = await qaCheckHome(temp, {
      rules: [
        {
          kind: "stage",
          stage: "qa",
          reply: (turn) => {
            if (!isSecond(turn)) return returns();
            correct?.();
            return marks([{ finding: 1, review: "silent" }]);
          },
        },
      ],
    });
    const id = await h.finished();
    const who = { by: "human", channel: "cli" };
    correct = () =>
      h.read((store) => {
        const ask = { result: "accepted" as const, findings: [], replaces: 1 };
        writeQa(store, id, ask, { who });
      });
    const qa = await h.checked(id);
    const [check] = await h.checks(id);
    expect(check).toMatchObject({
      result: "accepted",
      by: "human",
      checker: { task: qa },
    });
    expect(h.read((store) => store.getTask(qa)?.status)).toBe("completed");
  });
});
