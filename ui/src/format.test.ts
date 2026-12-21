// @vitest-environment node
import { expect, test } from "vitest";
import { isPersonAction } from "../../src/numbers/gates.ts";
import {
  actor,
  age,
  ageOrDash,
  benchCost,
  benchUsd,
  byteSize,
  clock,
  costText,
  duration,
  estimatedNote,
  money,
  msText,
  NOT_REPORTED,
  pctText,
  plural,
  shaPrefix,
  shortSha,
  stamp,
  statusLabel,
  statusMeaning,
  timeOfDay,
  tokens,
  turnsWithNoCost,
} from "./format.ts";

test("money: two decimals, four below a cent, none from a hundred dollars up", () => {
  expect(money(0)).toBe("$0.00");
  expect(money(0.0042)).toBe("$0.0042");
  expect(money(-0.0042)).toBe("$-0.0042");
  expect(money(0.7313)).toBe("$0.73");
  expect(money(1.5)).toBe("$1.50");
  expect(money(1234.4)).toBe("$1,234");
});

test("a benchmark's cost has four decimals, and one not reported says so", () => {
  expect(benchUsd(0.042)).toBe("$0.0420");
  expect(benchUsd(0)).toBe("$0.0000");
  expect(benchCost(0)).toBe("$0.0000");
  expect(benchCost(1.23456)).toBe("$1.2346");
  expect(benchCost(null)).toBe("not reported");
});

test("a duration is said in its two largest units", () => {
  expect(duration(-5)).toBe("0s");
  expect(duration(45_000)).toBe("45s");
  expect(duration(2500)).toBe("3s");
  expect(duration(12 * 60_000)).toBe("12m");
  expect(duration(125_000)).toBe("2m");
  expect(duration(3 * 3_600_000 + 5 * 60_000)).toBe("3h 05m");
  expect(duration(16_230_000)).toBe("4h 30m");
  expect(duration(50 * 3_600_000)).toBe("2d 2h");
  expect(duration(52 * 3_600_000)).toBe("2d 4h");
  expect(msText(null)).toBe("not reported");
  expect(msText(0)).toBe("0s");
  expect(msText(3 * 3_600_000 + 5 * 60_000)).toBe("3h 05m");
});

test("tokens, shares and sizes; a value not reported is never a zero", () => {
  expect(tokens(null)).toBe("not reported");
  expect(tokens(0)).toBe("0");
  expect(tokens(820)).toBe("820");
  expect(tokens(8200)).toBe("8.2k");
  expect(tokens(34_000)).toBe("34k");
  expect(tokens(1_200_000)).toBe("1.2M");
  expect(pctText(null)).toBe("not reported");
  expect(pctText(0)).toBe("0%");
  expect(pctText(0.6)).toBe("60%");
  expect(pctText(0.666)).toBe("67%");
  expect(byteSize(512)).toBe("512 B");
  expect(byteSize(1023)).toBe("1023 B");
  expect(byteSize(3482)).toBe("3.4 KB");
  expect(NOT_REPORTED).toBe("not reported");
});

test("a cost says its gaps, and one no turn reported is never $0.00", () => {
  const base = {
    inputTokens: null,
    outputTokens: null,
    estimatedUsd: null,
    estimated: 0,
  };
  expect(costText({ ...base, usd: null, reported: 0, notReported: 0 })).toEqual(
    { main: "—", note: "no agent turns", missing: true, estimated: false },
  );
  expect(costText({ ...base, usd: null, reported: 0, notReported: 2 })).toEqual(
    {
      main: "not reported",
      note: "2 turns reported no cost",
      missing: true,
      estimated: false,
    },
  );
  expect(costText({ ...base, usd: 1.2, reported: 1, notReported: 1 })).toEqual({
    main: "$1.20",
    note: "1 turn reported no cost",
    missing: false,
    estimated: false,
  });
  expect(costText({ ...base, usd: 0, reported: 3, notReported: 0 })).toEqual({
    main: "$0.00",
    note: null,
    missing: false,
    estimated: false,
  });
  expect(turnsWithNoCost(1)).toBe("1 turn reported no cost");
  expect(turnsWithNoCost(3)).toBe("3 turns reported no cost");
  expect(plural(1, "child", "children")).toBe("1 child");
});

test("an estimated cost is marked as one and is never added into a reported sum", () => {
  const base = { inputTokens: null, outputTokens: null };
  // Nothing reported, everything estimated: the amount is shown, marked as an estimate.
  expect(
    costText({
      ...base,
      usd: null,
      reported: 0,
      estimatedUsd: 0.0042,
      estimated: 2,
      notReported: 0,
    }),
  ).toEqual({
    main: "~$0.0042",
    note: "~$0.0042 estimated from token prices over 2 turns",
    missing: false,
    estimated: true,
  });
  // A mixed sum: the number is the reported cost, and the note says what is estimated beside it.
  expect(
    costText({
      ...base,
      usd: 1.2,
      reported: 1,
      estimatedUsd: 0.5,
      estimated: 1,
      notReported: 1,
    }),
  ).toEqual({
    main: "$1.20",
    note: "~$0.50 estimated from token prices over 1 turn · 1 turn reported no cost",
    missing: false,
    estimated: false,
  });
  expect(estimatedNote(0.5, 1)).toBe(
    "~$0.50 estimated from token prices over 1 turn",
  );
});

test("times are local, say a gap as a dash, and keep a text that is no time", () => {
  expect(stamp(undefined)).toBe("—");
  expect(stamp("not a time")).toBe("not a time");
  expect(stamp("")).toBe("");
  expect(stamp("2026-03-08T08:15:01")).toBe("2026-03-08 08:15:01");
  const at = new Date(2026, 2, 2, 9, 5, 4);
  expect(stamp(at.toISOString())).toBe("2026-03-02 09:05:04");
  expect(timeOfDay("2026-03-08T08:15:01")).toBe("08:15:01");
  expect(timeOfDay(undefined)).toBe("");
  expect(clock(at)).toBe("09:05:04");
});

test("an age is measured on the server's clock, and an unknown one is a dash", () => {
  const now = "2026-03-08T12:00:00Z";
  expect(age("2026-03-08T11:00:00Z", now)).toBe("1h 00m");
  expect(ageOrDash("2026-03-08T11:00:00Z", now)).toBe("1h 00m");
  expect(ageOrDash("2026-03-08T11:59:15Z", now)).toBe("45s");
  expect(ageOrDash(undefined, now)).toBe("—");
});

test("a commit hash is cut to ten characters; a missing one is a dash", () => {
  expect(shortSha("65e7b5e78d151eaefe42")).toBe("65e7b5e78d");
  expect(shortSha("0123456789abcdef")).toBe("0123456789");
  expect(shortSha("abc")).toBe("abc");
  expect(shortSha(undefined)).toBe("—");
  expect(shortSha(null)).toBe("—");
  expect(shortSha("")).toBe("—");
  expect(shaPrefix("0123456789abcdef")).toBe("0123456789");
  expect(shaPrefix("")).toBe("");
});

test("an action by a script, a test, CI or a bot is never a person's", () => {
  expect(actor({ by: "dana", channel: "cli", interactive: true })).toEqual({
    person: true,
    text: "by dana via cli, in an interactive terminal",
  });
  expect(actor({ by: "dana", channel: "cli", interactive: false }).person).toBe(
    false,
  );
  expect(
    actor({ by: "dana", channel: "ci-runner", interactive: true }).person,
  ).toBe(false);
  expect(actor({ by: "human", channel: "ci-runner" }).person).toBe(false);
  expect(
    actor({ by: "test-operator", channel: "cli", interactive: true }).person,
  ).toBe(false);
  expect(actor({ by: "bot_api", channel: "cli" }).text).toBe(
    "by bot_api via cli — non-interactive: a script or test operator, not a person at a terminal",
  );
  expect(actor({ by: "robotics", channel: "cli" }).text).toBe(
    "by robotics via cli — whether a person typed it is not recorded",
  );
  expect(actor({}).text).toBe(
    "by unknown via unknown — whether a person typed it is not recorded",
  );
  expect(
    actor({ by: undefined, channel: undefined, interactive: undefined }).person,
  ).toBe(false);
});

test("the numbers and the page agree on what counts as a person", () => {
  const cases = [
    { by: "human", channel: "cli", interactive: true },
    { by: "human", channel: "cli", interactive: false },
    { by: "human", channel: "cli" },
    { by: "human", channel: "script", interactive: true },
    { by: "ci-bot", channel: "cli", interactive: true },
    { by: "test-operator", channel: "cli", interactive: true },
    // A CI or bot channel named by one of its words, and words that only look like one.
    { by: "human", channel: "ci-runner", interactive: true },
    { by: "human", channel: "bot-api", interactive: true },
    { by: "human", channel: "github_ci", interactive: true },
    { by: "human", channel: "latest", interactive: true },
    { by: "human", channel: "robot", interactive: true },
    {},
  ];
  for (const who of cases)
    expect(isPersonAction(who), JSON.stringify(who)).toBe(actor(who).person);
  expect(
    actor({ by: "human", channel: "ci-runner", interactive: true }).person,
  ).toBe(false);
  expect(
    actor({ by: "human", channel: "latest", interactive: true }).person,
  ).toBe(true);
});

test("a status has its label and its meaning", () => {
  expect(statusLabel("waiting_gate")).toBe("at a gate");
  expect(statusMeaning("cancelled")).toBe(
    "stopped by a person; it does not continue",
  );
});
