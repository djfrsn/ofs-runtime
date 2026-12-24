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

/** What a landing's run says when it neither merged the pull request nor queued it. */
const DID_NOTHING =
  /^(?:landing: (?:checks (?:running|failed)|took in |the forge is working out |another change is landing|gh could not read the pull request)|waiting: a person must merge )/;

const Landed = z.looseObject({
  result: z.string(),
  commit: z.string().optional(),
  landing: z.string().optional(),
});

/** Whether the landing may have acted after its visit ended with `outputs`. */
function actedAfter(outputs: Json, before: boolean): boolean {
  const said = Landed.safeParse(outputs).data;
  // Both are said of a pull request that is open and in no queue: what came before is over.
  if (said?.result === "behind" || said?.result === "failed") return false;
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
