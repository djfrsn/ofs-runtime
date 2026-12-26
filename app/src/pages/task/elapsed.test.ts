// @module-tag ordinary
/** The times of a task: that the parts add up, and where they stand on the axis. */
import { expect, test } from "vitest";
import {
  dayClockText,
  forgeOf,
  groupsOf,
  secondsOf,
  spentOf,
} from "./elapsed.ts";
import { axisOf, trackOf } from "./elapsed-axis.ts";
import type { ElapsedData, StretchData } from "./elapsed-reads.ts";

const START = Date.parse("2026-01-15T08:00:00.000Z");
const GROUPS = new Map<string, StretchData["group"]>([
  ["approval", "waiting"],
  ["machine-wait", "waiting"],
  ["forge-wait", "waiting"],
  ["setup", "setup"],
]);

type Lengths = readonly (readonly [StretchData["kind"], number | undefined])[];

/** Stages one after the other, each a list of attempts; a length that is not given goes on. */
function dataOf(stages: Record<string, readonly Lengths[]>): ElapsedData {
  let at = START;
  const visits = Object.entries(stages).map(([stage, attempts]) => ({
    ...(stage !== "" && { stage, visit: 1 }),
    attempts: attempts.map((lengths, n) => ({
      attempt: n + 1,
      stretches: lengths.map(([kind, ms]) => {
        const start = new Date(at).toISOString();
        at += ms ?? 0;
        return {
          kind,
          group: GROUPS.get(kind) ?? "work",
          start,
          ...(ms !== undefined && { ms }),
        };
      }),
    })),
  }));
  const running = visits.some(({ attempts }) =>
    attempts.some(({ stretches }) => stretches.some((one) => !("ms" in one))),
  );
  const now = new Date(at).toISOString();
  return { now, startedAt: new Date(START).toISOString(), running, visits };
}

const sum = (all: readonly { readonly seconds: number }[]) =>
  all.reduce((total, { seconds }) => total + seconds, 0);

const UNEVEN = dataOf({
  "": [[["setup", 1700]]],
  implement: [
    [
      ["thinking", 1600],
      ["commands", 2600],
      ["thinking", 900],
      ["checks", 3700],
    ],
    [
      ["thinking", 400],
      ["checks", 5650],
    ],
  ],
  ship: [[["approval", undefined]]],
});

test("in whole seconds every kind, attempt and stage adds up to the time over it, at every moment", () => {
  const read = Date.parse(UNEVEN.now);
  for (let later = 0; later < 5000; later += 370) {
    const spent = spentOf(UNEVEN, read + later, "GitHub");
    expect(spent.seconds).toBe(Math.floor((read - START + later) / 1000));
    expect(sum(spent.visits)).toBe(spent.seconds);
    expect(sum(spent.parts)).toBe(spent.seconds);
    const { groups, alone } = groupsOf(spent);
    expect(sum(groups) + sum(alone)).toBe(spent.seconds);
    for (const { kind, seconds } of spent.parts)
      expect(
        spent.visits.reduce((all, one) => all + secondsOf(one, kind), 0),
      ).toBe(seconds);
    for (const visit of spent.visits) {
      expect(sum(visit.attempts)).toBe(visit.seconds);
      expect(sum(visit.parts)).toBe(visit.seconds);
    }
  }
});

test("attempts of one number, as a retry leaves them, are one attempt with the time of both, and it grows", () => {
  const data = dataOf({
    implement: [
      [["thinking", 10_000]],
      [["checks", 20_000]],
      [["thinking", undefined]],
    ],
  });
  const [visit] = data.visits;
  const [first, second, again] = visit?.attempts ?? [];
  if (!first || !second || !again) throw new Error("no attempts");
  const retried = {
    ...data,
    visits: [{ ...visit, attempts: [first, second, { ...again, attempt: 1 }] }],
  };
  const spent = spentOf(retried, Date.parse(data.now) + 5000, "GitHub");
  const [own] = spent.visits;
  expect(
    own?.attempts.map(({ attempt, seconds }) => [attempt, seconds]),
  ).toEqual([
    [1, 15],
    [2, 20],
  ]);
  expect(own?.seconds).toBe(35);
  // On the axis what was tried again comes after the attempt between.
  const { pieces } = trackOf(
    own?.attempts.flatMap(({ stretches }) => stretches) ?? [],
    axisOf(spent),
    undefined,
  );
  expect(pieces.map(({ kind }) => kind)).toEqual([
    "thinking",
    "checks",
    "thinking",
  ]);
  expect(pieces.at(-1)?.live).toBe(true);
});

test("as time passes only what goes on grows", () => {
  const read = Date.parse(UNEVEN.now);
  const now = spentOf(UNEVEN, read, "GitHub");
  const later = spentOf(UNEVEN, read + 90_000, "GitHub");
  expect(later.seconds - now.seconds).toBe(90);
  expect(
    later.visits.slice(0, 2).map(({ seconds, parts }) => [seconds, parts]),
  ).toEqual(
    now.visits.slice(0, 2).map(({ seconds, parts }) => [seconds, parts]),
  );
  expect(secondsOf(later, "approval")).toBe(secondsOf(now, "approval") + 90);
});

test("a wait for the forge has the name of the forge", () => {
  expect(forgeOf([{ repository: "example-org/shop" }])).toBe("GitHub");
  expect(forgeOf([{ repository: "github:example-org/shop" }])).toBe("GitHub");
  expect(forgeOf([{ repository: "gitlab:example-org/shop" }])).toBe("GitLab");
  expect(forgeOf([{ repository: "forge.example.org:shop" }])).toBe(
    "forge.example.org",
  );
  const data = dataOf({ land: [[["forge-wait", 5000]]] });
  expect(spentOf(data, 0, "GitLab").parts).toEqual([
    { kind: "forge-wait", name: "GitLab wait", seconds: 5 },
  ]);
});

test("a time of day has its date when it was not today, and its year when that was another", () => {
  const now = Date.parse("2026-01-15T10:42:00.000Z");
  expect(dayClockText("2026-01-15T08:19:50.000Z", now)).toBe("8:19 AM");
  expect(dayClockText("2026-01-12T20:44:00.000Z", now)).toBe("Jan 12, 8:44 PM");
  expect(dayClockText("2025-12-22T08:52:00.000Z", now)).toBe(
    "Dec 22, 2025, 8:52 AM",
  );
});

const MINUTE = 60_000;

test("a wait of hours is cut on the axis: the rest keeps the room, in its order", () => {
  const spent = spentOf(
    dataOf({
      implement: [[["thinking", 20 * MINUTE]]],
      ship: [[["approval", 9 * 60 * MINUTE]]],
      land: [[["forge-wait", 5 * MINUTE]]],
    }),
    0,
    "GitHub",
  );
  const axis = axisOf(spent);
  const [implement, ship, land] = spent.visits.map(({ attempts }) =>
    trackOf(attempts[0]?.stretches ?? [], axis, undefined),
  );
  expect(ship?.cuts).toHaveLength(1);
  expect(ship?.pieces[0]?.width).toBeCloseTo(16);
  expect(implement?.cuts).toEqual([]);
  // 84 shares for 25 minutes.
  expect(implement?.pieces[0]?.width).toBeCloseTo((84 * 20) / 25);
  expect(land?.pieces[0]?.width).toBeCloseTo((84 * 5) / 25);
  expect(axis.at(spent.ms)).toBeCloseTo(100);
  const places = axis.ticks.map(({ at }) => at);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
  expect(axis.ticks[0]).toEqual({ at: 0, text: "0" });
});

test("two waits of hours are both cut, and a task with neither is not", () => {
  const long = [["approval", 9 * 60 * MINUTE]] as const;
  const both = axisOf(
    spentOf(
      dataOf({
        plan: [long],
        implement: [[["thinking", 20 * MINUTE]]],
        ship: [long],
      }),
      0,
      "GitHub",
    ),
  );
  expect(both.cuts).toHaveLength(2);
  expect(
    both.at(both.cuts[1]?.from ?? 0) - both.at(both.cuts[0]?.to ?? 0),
  ).toBeCloseTo(68);
  expect(
    axisOf(
      spentOf(
        dataOf({
          implement: [[["thinking", 60 * MINUTE]]],
          ship: [[["approval", 35 * MINUTE]]],
        }),
        0,
        "GitHub",
      ),
    ).cuts,
  ).toEqual([]);
});

test("steps too short to see are drawn together, with their true shares, and a very short stage is a mark", () => {
  const short = Array.from({ length: 20 }, (_, n) =>
    n % 2 === 0 ? (["thinking", 3000] as const) : (["commands", 1000] as const),
  );
  const spent = spentOf(
    dataOf({
      implement: [short],
      build: [[["checks", 60 * MINUTE]]],
      note: [[["thinking", 4000]]],
    }),
    0,
    "GitHub",
  );
  const axis = axisOf(spent);
  const [implement, , note] = spent.visits.map(({ attempts }) =>
    trackOf(attempts[0]?.stretches ?? [], axis, undefined),
  );
  const pieces = implement?.pieces ?? [];
  expect(pieces.length).toBeLessThan(short.length);
  const width = (kind: string) =>
    pieces
      .filter((piece) => piece.kind === kind)
      .reduce((all, piece) => all + piece.width, 0);
  expect(width("thinking") / width("commands")).toBeCloseTo(3);
  expect(note?.pieces).toMatchObject([{ kind: "thinking", mark: true }]);
});
