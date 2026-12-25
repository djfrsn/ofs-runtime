/**
 * Whether a pull request that is found merged was merged by the task's own landing
 * (docs/delivery.md, "What the runtime notices"). Read from the task's log: the runs of the
 * factory's landing command and what each said (docs/delivery.md, "Landing"). Where the log cannot
 * tell, the answer is that the landing may have done it, and nothing is recorded.
 */
import { z } from "zod";
import type { Json, Stage } from "../model/types.js";
import { runSettings } from "./config.js";
import type { NewEvent, OfsEvent } from "./events.js";
import { mergeNoticed, type MergedAs } from "./intervention-noticed.js";

/**
 * A stage that lands the pull request with the settings of docs/delivery.md: a command given
 * `PULL_REQUEST`, and `LAND_BY` or `LAND_COMPLETE`. What any other command does with a pull
 * request the runtime cannot know.
 */
function lands(stage: Stage): boolean {
  const names = new Set(Object.keys(runSettings(stage)?.env ?? {}));
  return (
    names.has("PULL_REQUEST") &&
    (names.has("LAND_BY") || names.has("LAND_COMPLETE"))
  );
}

/** The names of the stages that land. */
export function landingStages(stages: readonly Stage[]): Set<string> {
  return new Set(stages.filter(lands).map((stage) => stage.name));
}

/**
 * What a landing's run says when it neither merged the pull request nor queued it: the waits of
 * the shipped scripts (docs/delivery.md, "Landing") but those after which it may have. Those are
 * the merge queue, a merge it asked for, a forge or a remote that did not answer, and a landing
 * from before a restart that has not ended.
 */
const DID_NOTHING = new RegExp(
  `^(?:waiting: a person must merge |landing: (?:${[
    "checks (?:running|failed)",
    "took in ",
    "the forge is working out ",
    "the forge did not take ",
    "another change is landing",
    "a task that mends the base goes first",
    "a change of the batch went away",
    "the check of \\d+ changes together failed",
    "gh could not read the pull request",
    // These begin with the name of the base.
    "\\S+ could not be fetched from ",
    "\\S+ moved while the change was checked",
    "\\S+ at [0-9a-f]+ fails the check too",
    // And these with the name of the remote.
    "\\S+ did not say where the pull request's branch is",
    "\\S+ did not take the pull request's branch back ",
  ].join("|")}))`,
);

/** The results that are said of a pull request that is open and in no queue. */
const NOT_LANDED = new Set(["behind", "failed", "broken"]);

const Landed = z.looseObject({
  result: z.string(),
  commit: z.string().optional(),
  landing: z.string().optional(),
});

/** Whether the landing may have acted after its visit ended with `outputs`. */
function actedAfter(outputs: Json, before: boolean): boolean {
  const said = Landed.safeParse(outputs).data;
  // What came before is over.
  if (said !== undefined && NOT_LANDED.has(said.result)) return false;
  return before || !DID_NOTHING.test(said?.landing ?? "");
}

/**
 * Whether a run of a landing in `events` may have merged the pull request or put it in the queue.
 * Only a run that ended and said it did neither counts as one that did not.
 */
export function mayHaveLanded(
  events: readonly OfsEvent[],
  stages: ReadonlySet<string>,
): boolean {
  let acted = false;
  let open = false;
  const ofLanding = events.filter(
    (e) => e.stage !== undefined && stages.has(e.stage),
  );
  for (const e of ofLanding) {
    if (e.type === "command.started") {
      // A start before this one that has no end that says anything: a run that was cut or failed.
      acted ||= open;
      open = true;
    } else if (e.type === "command.retry_scheduled") {
      acted ||= !DID_NOTHING.test(e.payload.note ?? "");
      open = false;
    } else if (e.type === "output.accepted") {
      acted = actedAfter(e.payload.outputs, acted);
      open = false;
    }
  }
  return acted || open;
}

/**
 * The event of a pull request that a landing's run found merged by somebody else. A run that
 * landed it itself says how it was `checked`, and one with more to tell says it in a `note`: with
 * either nothing is recorded.
 */
export function mergedOutside(
  events: readonly OfsEvent[],
  stage: string,
  stages: ReadonlySet<string>,
  outputs: Json,
): NewEvent[] {
  if (!stages.has(stage)) return [];
  const said = Landed.safeParse(outputs).data;
  if (said?.result !== "merged" || "checked" in said || "note" in said)
    return [];
  // The run that says so is the last start in the log: what the ones before it did is asked.
  const now = events.findLastIndex(
    (e) => e.type === "command.started" && e.stage === stage,
  );
  if (mayHaveLanded(events.slice(0, now), stages)) return [];
  const merged: MergedAs = {};
  if (said.commit !== undefined && said.commit !== "")
    merged.commit = said.commit;
  return [mergeNoticed("landing", merged)];
}
