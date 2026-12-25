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

/** `core / fix-login`: a task and its suite. */
const benchTask = (p: Payload) =>
  `${str(p["suite"]) ?? "?"} / ${str(p["task"]) ?? "?"}`;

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
      ...quiet(
        str(p["reason"]),
        took(p["durationMs"]),
        costText(p["costUsd"]),
        p["costUnknown"] === true ? "its cost is not known" : undefined,
      ),
    ),
  "bench.run.trial.judged": (p) =>
    plain(
      "info",
      `Benchmark trial ${trialText(p)} judged: ${p["graded"] === true ? "graded, hidden" : "no verdict"}`,
      ...quiet(str(p["notRun"])),
    ),
  "bench.task.check.started": (p) =>
    plain(
      "play",
      `Check of ${benchTask(p)} started`,
      ...quiet(str(p["check"])),
    ),
  "bench.task.checked": (p) => {
    const what = quiet(str(p["check"]));
    return p["passed"] === true
      ? good("check", `Benchmark task ${benchTask(p)} passed a check`, ...what)
      : failed(
          "cross",
          { fail: `Benchmark task ${benchTask(p)} failed a check` },
          ...what,
          ...quiet(...list(p["problems"]).map(str)),
        );
  },
  "bench.task.read": (p) =>
    plain(
      "info",
      `Request and exam of ${benchTask(p)} compared by a model`,
      ...quiet(
        str(p["model"]),
        `${plural(list(p["examAsks"]).length, "gap")} in the request`,
        `${plural(list(p["requestAsks"]).length, "gap")} in the exam`,
      ),
    ),
  "bench.task.decided": (p) =>
    plain(
      "info",
      `Benchmark task ${benchTask(p)} ${p["accepted"] === true ? "accepted" : "left out"}`,
      ...quiet(str(p["reason"])),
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
