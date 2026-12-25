import { expect, test } from "vitest";
import { tookText } from "../kit/format.ts";
import { minutesAgo } from "./made-up.ts";
import {
  FAILED,
  FROM_THE_LOG,
  madeUpPull,
  MERGED,
  READY,
  RUNNING,
} from "./made-up-pulls.ts";
import { NamedPull, shownPull } from "./pulls.ts";

const NOW = minutesAgo(0);

const check = (state: string, name = state) => ({ name, state });
const withChecks = (states: readonly string[], unread?: number) => {
  const pull = NamedPull.parse({
    ...madeUpPull(1),
    checks: states.map((state) => check(state)),
    ...(unread !== undefined && { unread }),
  });
  if (pull === undefined) throw new Error("the server says it so");
  return pull;
};

test.each([
  ["failed", ["failed", "running", "passed"]],
  ["running", ["passed", "running"]],
  ["running", ["passed", "queued"]],
  ["running", ["passed", "expected"]],
  ["ready", ["passed", "skipped"]],
  // One that ended without a verdict is no pass, and neither is a state this page does not know.
  ["open", ["passed", "stopped"]],
  ["open", ["passed", "a-new-state"]],
  ["open", ["skipped"]],
  ["open", []],
])("an open one is %s with the checks %j", (state, checks) => {
  expect(shownPull(withChecks(checks), NOW).state).toBe(state);
});

test("one with checks nobody read is not called ready", () => {
  expect(shownPull(withChecks(["passed"], 2), NOW).state).toBe("open");
});

test("a draft, a merged and a closed one are that, whatever their checks say", () => {
  const states = (["draft", "merged", "closed"] as const).map(
    (state) => shownPull({ ...FAILED, state }, NOW).state,
  );
  expect(states).toEqual(["draft", "merged", "closed"]);
  expect(
    [READY, RUNNING, FAILED].map((one) => shownPull(one, NOW).state),
  ).toEqual(["ready", "running", "failed"]);
});

test("a check that runs is counted to now, one that ended to its end, and one that waits has no time", () => {
  const [first, , , last] = shownPull(RUNNING, NOW).checks?.list ?? [];
  expect(first).toMatchObject({ word: "Passed", time: "2m 00s" });
  expect(last).toMatchObject({ word: "Running", time: "2m 00s" });
  expect(shownPull(withChecks(["queued"]), NOW).checks?.list[0]?.time).toBe("");
});

test("how old it is is said where it can still change, and not when it is new", () => {
  expect(shownPull(READY, NOW).age).toBeUndefined();
  expect(shownPull(FROM_THE_LOG, NOW).age).toBe("As of 3h ago");
  expect(shownPull({ ...READY, at: minutesAgo(30 * 60) }, NOW).age).toBe(
    "As of yesterday",
  );
  expect(
    shownPull({ ...MERGED, at: minutesAgo(180) }, NOW).age,
  ).toBeUndefined();
  expect(shownPull({ number: 1, state: "open" }, NOW).age).toBeUndefined();
});

test("a row without one, or with one that is said in another way, has none", () => {
  expect(shownPull(undefined, NOW)).toBeUndefined();
  expect(NamedPull.parse(undefined)).toBeUndefined();
  expect(NamedPull.parse({ number: "12" })).toBeUndefined();
});

test.each([
  [18_400, "18s"],
  [62_000, "1m 02s"],
  [3_840_000, "1h 04m"],
  [-5, "0s"],
])("%d thousandths of a second are %s", (ms, text) => {
  expect(tookText(ms)).toBe(text);
});
