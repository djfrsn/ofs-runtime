/** The words of the events of a scorer: a grade, one that is hidden, a second judgement, and none. */
import {
  failed,
  num,
  obj,
  plain,
  quiet,
  type Say,
  str,
} from "./event-parts.ts";

export const SAYS_SCORE = {
  "score.recorded": (p) => {
    const scorer = str(p["scorer"]) ?? "";
    const hidden = obj(p["hidden"]);
    if (p["hidden"] !== undefined)
      return plain(
        "eye",
        `Graded by ${scorer}; the grade is hidden`,
        ...quiet(
          str(hidden["why"]),
          `${num(hidden["graded"]) ?? 0} graded`,
          str(hidden["cost"]),
          `${num(hidden["labelled"]) ?? 0} of ${num(hidden["needs"]) ?? 0} labels done`,
        ),
      );
    return plain(
      "eye",
      `Score ${scorer}: ${str(p["label"]) ?? ""}`,
      ...quiet(
        num(p["score"]) === undefined ? undefined : String(num(p["score"])),
        p["passed"] === true
          ? "pass"
          : p["passed"] === false
            ? "fail"
            : undefined,
        str(p["reason"]),
      ),
    );
  },
  "score.repeated": (p) =>
    plain(
      "eye",
      `${str(p["scorer"]) ?? "A scorer"} judged a second time: ${p["same"] === true ? "the same label" : "another label"}`,
      ...quiet(str(p["label"])),
    ),
  "score.rejected": (p) =>
    failed(
      "cross",
      { fail: "Judge answer rejected" },
      ...quiet(str(p["scorer"]), `attempt ${num(p["attempt"]) ?? 1}`),
    ),
  "score.failed": (p) =>
    failed(
      "cross",
      { fail: "No score" },
      ...quiet(str(p["scorer"]), str(p["reason"])),
    ),
} satisfies Readonly<Record<string, Say>>;
