/**
 * Gate answers folded from a log: what was answered, by whom, and whether the answer was typed
 * in an interactive terminal (which only the `gate.answered` event records).
 */
import { describe, expect, it } from "vitest";
import type { JsonObject } from "../../src/model/types.js";
import {
  foldGateAnswer,
  gateAnswers,
  GATE_ANSWER_EVENT_TYPES,
  type NumbersEvent,
} from "../../src/numbers/index.js";

const answered = (
  at: string,
  payload: JsonObject,
  taskId = "t-aaaa11",
): NumbersEvent => ({ type: "gate.answered", time: at, taskId, payload });

describe("gate answers", () => {
  it("reads the gate id, the choice, the words, by, channel and interactive", () => {
    const answers = gateAnswers([
      answered("2026-03-01T09:00:00.000Z", {
        gateId: "g-one",
        gate: "ship",
        choice: "approve",
        by: "ada",
        channel: "cli",
        interactive: true,
      }),
      answered(
        "2026-03-01T10:00:00.000Z",
        {
          gateId: "g-two",
          gate: "ship",
          text: "Not yet.",
          by: "ci-operator",
          channel: "script",
          interactive: false,
        },
        "t-bbbb22",
      ),
    ]);
    expect(answers.get("g-one")).toEqual({
      gateId: "g-one",
      taskId: "t-aaaa11",
      at: "2026-03-01T09:00:00.000Z",
      choice: "approve",
      by: "ada",
      channel: "cli",
      interactive: true,
    });
    expect(answers.get("g-two")).toEqual({
      gateId: "g-two",
      taskId: "t-bbbb22",
      at: "2026-03-01T10:00:00.000Z",
      text: "Not yet.",
      by: "ci-operator",
      channel: "script",
      interactive: false,
    });
  });

  it("leaves out a field the log does not hold, and never guesses interactive", () => {
    const fact = gateAnswers([
      answered("2026-03-01T09:00:00.000Z", {
        gateId: "g-one",
        choice: "approve",
      }),
    ]).get("g-one");
    expect(fact).toEqual({
      gateId: "g-one",
      taskId: "t-aaaa11",
      at: "2026-03-01T09:00:00.000Z",
      choice: "approve",
    });
    expect(fact && "interactive" in fact).toBe(false);
  });

  it("ignores a field of the wrong type", () => {
    const fact = gateAnswers([
      answered("2026-03-01T09:00:00.000Z", {
        gateId: "g-one",
        choice: 7,
        by: null,
        interactive: "yes",
      }),
    ]).get("g-one");
    expect(fact).toEqual({
      gateId: "g-one",
      taskId: "t-aaaa11",
      at: "2026-03-01T09:00:00.000Z",
    });
  });

  it("skips every other event type, a payload that is not an object, and an event with no gate id", () => {
    const answers = gateAnswers([
      {
        type: "turn.completed",
        time: "2026-03-01T09:00:00.000Z",
        payload: { gateId: "g-one" },
      },
      {
        type: "gate.answered",
        time: "2026-03-01T09:00:01.000Z",
        payload: "not an object",
      },
      {
        type: "gate.answered",
        time: "2026-03-01T09:00:02.000Z",
        payload: { gate: "ship", choice: "approve" },
      },
    ]);
    expect(answers.size).toBe(0);
  });

  it("keeps the latest answer to the same gate", () => {
    const answers = gateAnswers([
      answered("2026-03-01T09:00:00.000Z", {
        gateId: "g-one",
        choice: "reject",
        interactive: false,
      }),
      answered("2026-03-01T11:00:00.000Z", {
        gateId: "g-one",
        choice: "approve",
        interactive: true,
      }),
    ]);
    expect(answers.get("g-one")).toMatchObject({
      choice: "approve",
      interactive: true,
      at: "2026-03-01T11:00:00.000Z",
    });
  });

  it("folds into a map the caller owns, and names the event types a reader must fetch", () => {
    const map = new Map();
    expect(
      foldGateAnswer(
        map,
        answered("2026-03-01T09:00:00.000Z", { gateId: "g-one" }),
      ),
    ).toBe(map);
    expect(map.size).toBe(1);
    expect(GATE_ANSWER_EVENT_TYPES).toEqual(["gate.answered"]);
  });

  it("takes the task id of the event when it has one, and an empty one otherwise", () => {
    const without = gateAnswers([
      {
        type: "gate.answered",
        time: "2026-03-01T09:00:00.000Z",
        payload: { gateId: "g-one" },
      },
    ]);
    expect(without.get("g-one")?.taskId).toBe("");
  });
});
