/** The attempts of a stage visit, as the page of a task reads them (`src/ui/server/api/attempts.ts`). */
import { describe, expect, it } from "vitest";
import { emptyCost, type VisitEvent } from "../../src/numbers/index.js";
import {
  type AttemptsByVisit,
  foldAttempt,
  withAttempts,
} from "../../src/ui/server/api/attempts.js";

const at = (minute: number) =>
  `2026-12-01T10:${String(minute).padStart(2, "0")}:00.000Z`;

const event = (
  minute: number,
  type: string,
  payload: Record<string, unknown>,
  stage = "check",
): VisitEvent => ({ type, time: at(minute), stage, payload });

function fold(events: readonly VisitEvent[]): AttemptsByVisit {
  const all: AttemptsByVisit = new Map();
  for (const one of events) foldAttempt(all, one);
  return all;
}

describe("the attempts of a stage visit", () => {
  it("gives each attempt how it ended: a failed check, a rejected output, a cut turn, an accepted output", () => {
    const all = fold([
      event(0, "turn.started", { kind: "stage", visit: 1, attempt: 1 }),
      event(2, "turn.completed", { kind: "stage", visit: 1, attempt: 1 }),
      event(3, "check.ran", {
        visit: 1,
        attempt: 1,
        name: "lint",
        command: "npm run lint",
        passed: true,
        exitCode: 0,
      }),
      event(4, "check.ran", {
        visit: 1,
        attempt: 1,
        name: "audit",
        command: "npm audit",
        passed: false,
        exitCode: 1,
        timedOut: false,
      }),
      event(4, "output.rejected", {
        visit: 1,
        attempt: 1,
        reason: "check audit failed",
      }),
      event(5, "turn.started", { kind: "stage", visit: 1, attempt: 2 }),
      event(7, "turn.completed", { kind: "stage", visit: 1, attempt: 2 }),
      event(7, "output.rejected", {
        visit: 1,
        attempt: 2,
        reason: "outputs.report is missing risk",
      }),
      event(8, "turn.started", { kind: "stage", visit: 1, attempt: 3 }),
      event(10, "error", {
        during: "turn",
        message: "the turn was cut",
        cut: {
          limit: "stall",
          limitSeconds: 120,
          lastActivity: 'tool call "npm audit fix" (execute, pending)',
          stage: "check",
          visit: 1,
        },
      }),
      event(11, "turn.started", { kind: "stage", visit: 2, attempt: 1 }),
      event(12, "turn.completed", { kind: "stage", visit: 2, attempt: 1 }),
      event(13, "output.accepted", {
        visit: 2,
        attempt: 1,
        outputs: { summary: "  Audit is clean.  ", risk: "low" },
      }),
    ]);
    expect(all.get("check@1")).toEqual([
      {
        attempt: 1,
        startedAt: at(0),
        endedAt: at(4),
        outcome: "check-failed",
        reason: "check audit failed",
        check: {
          name: "audit",
          command: "npm audit",
          exitCode: 1,
          timedOut: false,
        },
      },
      {
        attempt: 2,
        startedAt: at(5),
        endedAt: at(7),
        outcome: "rejected",
        reason: "outputs.report is missing risk",
      },
      {
        attempt: 3,
        startedAt: at(8),
        endedAt: at(10),
        outcome: "cut",
        cut: {
          limit: "stall",
          limitSeconds: 120,
          lastActivity: 'tool call "npm audit fix" (execute, pending)',
        },
      },
    ]);
    expect(all.get("check@2")).toEqual([
      {
        attempt: 1,
        startedAt: at(11),
        endedAt: at(13),
        outcome: "accepted",
        summary: "Audit is clean.",
      },
    ]);
  });

  it("counts no turn of an edge or a gate, no event without a stage, and no error that cut nothing", () => {
    const all = fold([
      event(0, "turn.started", { kind: "edge", visit: 1, attempt: 1 }),
      event(1, "turn.completed", { kind: "gate", visit: 1, attempt: 1 }),
      { type: "turn.started", time: at(2), payload: { kind: "stage" } },
      event(3, "error", { during: "turn", message: "the driver threw" }),
      event(4, "error", { cut: { limit: "max", stage: "check", visit: 4 } }),
    ]);
    expect([...all]).toEqual([]);
  });

  it("an attempt that runs has no end and no outcome; a visit with no attempt has no list", () => {
    const all = fold([
      event(0, "turn.started", { kind: "stage", visit: 1, attempt: 1 }),
    ]);
    const visit = (stage: string) => ({
      stage,
      visit: 1,
      startedAt: at(0),
      checks: [],
      cost: emptyCost(),
      turns: 0,
    });
    const [ran, other] = withAttempts([visit("check"), visit("other")], all);
    expect(ran?.attempts).toEqual([{ attempt: 1, startedAt: at(0) }]);
    expect(other).not.toHaveProperty("attempts");
  });
});
