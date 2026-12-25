/**
 * The rules of a loop: `x-ofs.loop`, which names an automation as one, and `x-ofs.poll.watch`,
 * which makes a poll read the factory's own log in place of a command (docs/improve.md, "Loops that
 * start tasks"); and `x-ofs.poll.landed`, which has merged changes checked (docs/review.md).
 * That the stage of `at` exists is checked on the expanded blueprint, in `src/resolve/check.ts`.
 */
import { isLogKind, KIND_WORDS } from "../../improve/kinds.js";
import type { LogSignalKind } from "../../improve/signals.js";
import type {
  Diagnostic,
  EffectiveFactory,
  Json,
  JsonObject,
} from "../../model/types.js";
import { diag } from "../codes.js";
import { isObject, isString, stringList } from "../json.js";
import { mergedCheckStage } from "../xofs-read-only.js";
import type { RuleContext } from "./context.js";

/** Every key the runtime reads in an automation's `x-ofs`; `ofs validate` warns of any other. */
export const AUTOMATION_KEYS = ["poll", "loop"] as const;

/** The value of one of those keys. The loader reads them through this, so a new one is listed above. */
export function automationSetting(
  data: JsonObject,
  key: (typeof AUTOMATION_KEYS)[number],
): Json | undefined {
  const x = data["x-ofs"];
  return isObject(x) ? x[key] : undefined;
}

/** The kinds of loop an automation can say it is. */
const LOOPS = ["self-improvement", "qa"] as const;
export type Loop = (typeof LOOPS)[number];

/** `ofs improve`'s own thresholds, and two weeks back. */
const DEFAULTS = { min: 3, tasks: 2, days: 14 };

/** The word of `problems` for every kind at once. */
export const ANY_PROBLEM = "any";

/** Whether the word names a kind of the log's problems, or all of them. */
const isProblem = (word: string): word is LogSignalKind | typeof ANY_PROBLEM =>
  word === ANY_PROBLEM || isLogKind(word);

/** What a `watch` counts: signals of one kind or of any, or the tasks a scorer failed. */
export type Watch = (
  | { problems: LogSignalKind | typeof ANY_PROBLEM; grades?: undefined }
  | { grades: string; problems?: undefined }
) & {
  /** Only what happened in this stage. */
  at?: string;
  /** A group starts a task with at least this many signals, ... */
  min: number;
  /** ... from at least this many different tasks, ... */
  tasks: number;
  /** ... all of them of the last so many days. */
  days: number;
};

/** The loop the automation says it is; undefined for none, or one there is not. */
export function loopOf(data: JsonObject): Loop | undefined {
  const said = automationSetting(data, "loop");
  return LOOPS.find((loop) => loop === said);
}

const count = (value: Json | undefined, fallback: number): number =>
  Number.isInteger(value) && Number(value) > 0 ? Number(value) : fallback;

/** The `watch` of a poll, or undefined when it has none or not one that can be read. */
export function watchOf(poll: JsonObject): Watch | undefined {
  const watch = poll["watch"];
  if (!isObject(watch)) return undefined;
  const { problems, grades, at } = watch;
  const limits: Pick<Watch, "at" | "min" | "tasks" | "days"> = {
    min: count(watch["min"], DEFAULTS.min),
    tasks: count(watch["tasks"], DEFAULTS.tasks),
    days: count(watch["days"], DEFAULTS.days),
  };
  if (isString(at)) limits.at = at;
  if (isString(problems) && grades === undefined && isProblem(problems))
    return { problems, ...limits };
  if (isString(grades) && problems === undefined) return { grades, ...limits };
  return undefined;
}

/** Which merged changes a poll has checked: all of high risk, and one in `oneIn` of the others. */
export interface Landed {
  oneIn: number;
  /** Only what landed within so many days. */
  days: number;
}

/** The `landed` of a poll; undefined when it has none. */
export function landedSetting(poll: JsonObject): Landed | undefined {
  const landed = poll["landed"];
  return isObject(landed)
    ? {
        oneIn: count(landed["oneIn"], 5),
        days: count(landed["days"], DEFAULTS.days),
      }
    : undefined;
}

/** `landed` in a factory where no stage checks a merged change. */
export const landedProblems = (
  poll: JsonObject,
  file: string,
  effective: EffectiveFactory,
): Diagnostic[] =>
  landedSetting(poll) === undefined || mergedCheckStage(effective)
    ? []
    : [
        diag(
          "automations/landed-without-stage",
          'x-ofs.poll.landed has merged changes checked, and no stage of the blueprint sets x-ofs.checkMerged: docs/review.md, "An agent that checks after the merge", has one to copy',
          { file, pointer: "/x-ofs/poll/landed" },
        ),
      ];

const AT = "/x-ofs/poll/watch";

/** What is wrong with where a poll's items come from: exactly one of `run`, `watch` and `landed`. */
export function sourceProblems(poll: JsonObject, file: string): Diagnostic[] {
  const { run, watch, landed, claim } = poll;
  if (watch === undefined && landed === undefined)
    return isString(run) && run.trim() !== ""
      ? []
      : [
          diag(
            "automations/poll-without-command",
            "x-ofs.poll needs `run`, the command that lists the items, or `watch`, the problem in finished tasks to look for, or `landed`, the merged changes to have checked",
            { file, pointer: "/x-ofs/poll" },
          ),
        ];
  const out: Diagnostic[] = [];
  const given = Object.entries({ run, watch, landed }).flatMap(
    ([key, value]) =>
      value === undefined ? [] : [`\`${key}\` (${JSON.stringify(value)})`],
  );
  if (given.length > 1)
    out.push(
      diag(
        "automations/poll-run-and-watch",
        `x-ofs.poll has both ${given.join(" and ")}; exactly one of them is allowed`,
        { file, pointer: "/x-ofs/poll" },
      ),
    );
  if (claim !== undefined)
    out.push(
      diag(
        "automations/watch-with-claim",
        "x-ofs.poll.claim belongs to a poll with `run`: what `watch` and `landed` find is in this factory's own log, and no other runtime takes it",
        { file, pointer: "/x-ofs/poll/claim" },
      ),
    );
  return watch === undefined ? out : [...out, ...watchProblems(watch, file)];
}

function watchProblems(watch: Json, file: string): Diagnostic[] {
  // The schema says what is wrong with one that is no object.
  const { problems, grades } = isObject(watch) ? watch : {};
  if ((problems === undefined) === (grades === undefined))
    return [
      diag(
        "automations/watch-not-one",
        `x-ofs.poll.watch has ${problems === undefined ? "neither `problems` nor `grades`" : "both `problems` and `grades`"}; exactly one of them is allowed`,
        { file, pointer: AT },
      ),
    ];
  if (isString(problems) && !isProblem(problems))
    return [
      diag(
        "automations/watch-unknown-problem",
        `no problem is named ${JSON.stringify(problems)}; allowed: ${[ANY_PROBLEM, ...Object.keys(KIND_WORDS)].join(", ")}`,
        { file, pointer: `${AT}/problems` },
      ),
    ];
  return [];
}

/** The names a loop refers to that are not there: the loop itself, and the scorer of `grades`. */
export function loopProblems(
  data: JsonObject,
  file: string,
  { tree, hasBlueprint }: Pick<RuleContext, "tree" | "hasBlueprint">,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const loop = automationSetting(data, "loop");
  if (loop !== undefined && loopOf(data) === undefined)
    out.push(
      diag(
        "automations/unknown-loop",
        `no loop is named ${JSON.stringify(loop)}; allowed: ${LOOPS.join(", ")}`,
        { file, pointer: "/x-ofs/loop" },
      ),
    );
  const poll = automationSetting(data, "poll");
  const watch = isObject(poll) ? watchOf(poll) : undefined;
  if (watch?.at !== undefined && !hasBlueprint)
    out.push(
      diag(
        "automations/watch-unknown-stage",
        `no blueprint stage named ${JSON.stringify(watch.at)}: factory.yaml has no blueprint, so leave \`at\` out`,
        { file, pointer: `${AT}/at` },
      ),
    );
  if (watch?.grades === undefined) return out;
  const { scorers } = tree.present;
  if (!scorers.has(watch.grades)) {
    out.push(
      diag(
        "automations/watch-unknown-scorer",
        `no scorer directory scorers/${watch.grades}/; ${allowed([...scorers], "the factory has no scorer")}`,
        { file, pointer: `${AT}/grades` },
      ),
    );
    return out;
  }
  // A scorer whose own file is broken has its own diagnostic, and no stages to compare with.
  const scorer = tree.scorers[watch.grades];
  const graded = stringList(scorer?.data["stages"]);
  if (
    scorer !== undefined &&
    watch.at !== undefined &&
    !graded.includes(watch.at)
  )
    out.push(
      diag(
        "automations/watch-unknown-stage",
        `the scorer ${watch.grades} grades no stage named ${JSON.stringify(watch.at)}; ${allowed(graded, "it grades no stage by name, so leave `at` out")}`,
        { file, pointer: `${AT}/at` },
      ),
    );
  return out;
}

/** The names there are, for the message about one there is not. */
export const allowed = (names: readonly string[], none: string): string =>
  names.length === 0 ? none : `allowed: ${names.join(", ")}`;
