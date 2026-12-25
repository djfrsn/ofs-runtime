/** The words of the events of a queued benchmark run, and of the trials it is made of. */
import { moneyText } from "../../kit/format.ts";
import {
  failed,
  good,
  list,
  num,
  obj,
  type Payload,
  plain,
  plural,
  quiet,
  type Say,
  str,
  took,
} from "./event-parts.ts";

/** `sonnet / fix-login #2`: which trial of the plan it is. */
const trialText = (p: Payload) =>
  `${str(p["configuration"]) ?? "?"} / ${str(p["task"]) ?? "?"} #${num(p["trial"]) ?? 1}`;

const costText = (value: unknown) => {
  const cost = num(value);
  return cost === undefined ? undefined : moneyText(cost);
};

export const SAYS_BENCH = {
  "bench.run.queued": (p) =>
    plain(
      "clock",
      { strong: "Benchmark run queued" },
      ...quiet(
        str(p["name"]),
        str(obj(p["suite"])["slug"]),
        plural(list(p["configurations"]).length, "configuration"),
        plural(list(p["tasks"]).length, "task"),
        plural(num(p["trials"]) ?? 0, "trial"),
        p["kind"] === "try-out" ? "try-out" : undefined,
      ),
    ),
  "bench.run.hurried": () =>
    plain("play", "Benchmark run put ahead of the tasks that wait"),
  "bench.run.cancelled": () =>
    plain("info", "Benchmark run cancelled: no further trial starts"),
  "bench.run.trial.started": (p) =>
    plain("play", `Benchmark trial ${trialText(p)} started`),
  "bench.run.trial.ended": (p) =>
    plain(
      "info",
      `Benchmark trial ${trialText(p)}: ${p["cut"] === true ? "cut, counted as not run" : (str(p["outcome"]) ?? "ended")}`,
      ...quiet(str(p["reason"]), took(p["durationMs"]), costText(p["costUsd"])),
    ),
  "bench.run.waiting": (p) =>
    plain("clock", "Benchmark run waits", ...quiet(str(p["reason"]))),
  "bench.run.ended": (p) => {
    const state = str(p["state"]) ?? "ended";
    const reason = quiet(str(p["reason"]));
    if (state === "succeeded") return good("check", "Benchmark run succeeded");
    return state === "failed"
      ? failed("cross", { fail: "Benchmark run failed" }, ...reason)
      : plain("info", `Benchmark run ${state}`, ...reason);
  },
} satisfies Readonly<Record<string, Say>>;
