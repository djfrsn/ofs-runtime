/** Time, cost and agent hours by the place the work ran at (docs/numbers.md, "By place"). */
import { describe, expect, it } from "vitest";
import type { JsonObject } from "../../src/model/types.js";
import {
  emptyTaskPlaces,
  foldTaskPlaces,
  placesReport,
  type NumbersEvent,
} from "../../src/numbers/index.js";

const at = (minute: number) =>
  new Date(Date.UTC(2026, 2, 1, 9, minute)).toISOString();

const event = (
  type: string,
  minute: number,
  payload: JsonObject,
): NumbersEvent => ({ type, time: at(minute), payload });

/** One conversation whose turns ran at two places, and a command of each kind. */
const MIXED = [
  event("setup.ran", 0, { durationMs: 10, place: "local" }),
  event("turn.started", 1, { sessionKey: "s", attempt: 1, place: "local" }),
  event("turn.completed", 2, {
    sessionKey: "s",
    attempt: 1,
    durationMs: 1000,
    toolMs: 400,
    usage: { costUsd: 1 },
  }),
  event("check.ran", 3, { durationMs: 20, place: "attic" }),
  // Nothing ran: the pass of an earlier run is counted once.
  event("check.ran", 4, { durationMs: 0, place: "attic", passedBefore: "e" }),
  // The next visit of the same conversation begins at attempt 1 again, elsewhere.
  event("turn.started", 5, { sessionKey: "s", attempt: 1, place: "attic" }),
  event("turn.completed", 6, {
    sessionKey: "s",
    attempt: 1,
    durationMs: 3000,
    usage: { estimatedCostUsd: 2 },
  }),
  event("command.started", 7, { place: "attic" }),
  event("command.ended", 8, { durationMs: 30 }),
  event("finally.started", 9, { place: "local" }),
  event("finally.ended", 10, { durationMs: 40 }),
];

const folded = (events: readonly NumbersEvent[]) => {
  const task = emptyTaskPlaces("t");
  for (const one of events) foldTaskPlaces(task, one);
  return [task];
};

/** The same log as it was written before places were recorded. */
const withoutPlaces = MIXED.map(({ payload, ...rest }) => ({
  ...rest,
  payload: { ...Object(payload), place: undefined },
}));

describe("the numbers by place", () => {
  it("gives each turn and command to the place its start names, and adds up to the total", () => {
    const { total, byPlace } = placesReport(folded(MIXED));
    expect(byPlace).toMatchObject([
      {
        place: "attic",
        timeMs: 3050,
        agentTime: { ms: 3000, turns: 1 },
        commandTime: { ms: 50, commands: 2 },
        cost: { usd: null, estimatedUsd: 2 },
      },
      {
        place: "local",
        timeMs: 1050,
        agentTime: { ms: 1000, toolMs: 400, turns: 1 },
        commandTime: { ms: 50, commands: 2 },
        cost: { usd: 1, estimatedUsd: null },
      },
    ]);
    expect(total).toMatchObject({
      timeMs: 4100,
      agentTime: { ms: 4000, toolMs: 400, turns: 2 },
      commandTime: { ms: 100, commands: 4 },
      cost: { usd: 1, estimatedUsd: 2 },
    });
  });

  it("gives one row, local, equal to the total for a log without places", () => {
    const { total, byPlace } = placesReport(folded(withoutPlaces));
    expect(byPlace).toEqual([{ place: "local", ...total }]);
    expect(total.timeMs).toBe(4100);
  });

  it("counts what returned since a time, and has no row for a place with nothing since", () => {
    const since = Date.parse(at(9));
    const { total, byPlace } = placesReport(folded(MIXED), since);
    expect(byPlace.map(({ place }) => place)).toEqual(["local"]);
    expect(total).toMatchObject({ timeMs: 40, agentTime: { turns: 0 } });
    expect(placesReport([]).byPlace).toEqual([]);
  });
});
