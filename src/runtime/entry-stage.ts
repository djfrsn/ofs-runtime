/**
 * The stage a new task enters at: the one it was asked with, the one that proposes its criteria, or,
 * for `ofs improve` and `ofs qa check`, the one that does their work; and why a stage asked for is
 * refused.
 */
import { deliveryEntryRefusal } from "../deliver/entry.js";
import type { TaskCriterion } from "../exec/events.js";
import type { PollTrigger } from "../load/poll.js";
import {
  changeStage,
  mergedCheckStage,
  proposingStage,
} from "../load/xofs-read-only.js";
import { stageNames } from "../load/xofs-run.js";
import type { EffectiveFactory } from "../model/types.js";
import { LookupError } from "./records.js";

/** The factory a task is started in, as far as its entry stage goes. */
interface In {
  entry: { name: string };
  effective: EffectiveFactory;
}

/** The parts of a start that say where it enters. */
interface Entry {
  entryStage?: string | undefined;
  criteria?: readonly TaskCriterion[] | undefined;
  purpose?: Purpose | undefined;
}

/**
 * What a task is for that makes no change of its own: it proposes an improvement (`ofs improve`)
 * or checks a merged change (`ofs qa check`), for a person or for the loop that looks for it. Each
 * has a stage no other start may name.
 */
export type Purpose = "propose" | "check";

/** Refuses an entry stage the blueprint does not have, or that a start may not name. */
export function refuseEntry(
  { entry, effective }: In,
  asked: string,
  stages: readonly string[],
): void {
  if (!stages.includes(asked)) {
    throw new LookupError(
      `${asked} is not a stage of ${entry.name}; stages: ${stages.join(", ")}`,
    );
  }
  if (asked === changeStage(effective)?.name)
    throw new LookupError(
      `stage ${asked} of ${entry.name} proposes an improvement from problems of earlier tasks, which only ofs improve and a loop with x-ofs.poll.watch give it: run ofs improve`,
    );
  if (asked === mergedCheckStage(effective)?.name)
    throw new LookupError(
      `stage ${asked} of ${entry.name} checks a change that was merged, which only ofs qa check gives it: run ofs qa check <task>`,
    );
  // A task cannot be steered past the review or the gate that guards a delivery (decision 296).
  const refused = deliveryEntryRefusal(effective, asked);
  if (refused !== undefined) throw new LookupError(refused);
}

/**
 * The stage the task enters at: the one asked for (`--stage`), or, for a request without
 * criteria in a factory that has them proposed (`x-ofs.request.criteria: proposed`), the stage
 * that proposes them. Such a request cannot be steered past that stage: it would run with no
 * criteria and nobody asked for any.
 */
export function entryStageOf(
  { entry, effective }: In,
  options: Entry,
): string | undefined {
  // Such a task makes no change, so there is nothing for criteria to say of it.
  if (options.purpose === "propose") return changeStage(effective)?.name;
  if (options.purpose === "check") return checkStageOf({ entry, effective });
  const { entryStage: asked, criteria = [] } = options;
  const proposing = criteria.length > 0 ? undefined : proposingStage(effective);
  if (proposing !== undefined && asked !== undefined && asked !== proposing)
    throw new LookupError(
      `${entry.name} has acceptance criteria proposed for a request without them (x-ofs.request.criteria: proposed), and that starts at stage ${proposing}, not at ${asked}: give the criteria with \`ofs run --criteria <file>\` (or start_task's \`criteria\`), or leave the stage out`,
    );
  return proposing ?? asked;
}

/** The stage that checks merged changes; refuses a factory without one, and names what to add. */
function checkStageOf({ entry, effective }: In): string {
  const stage = mergedCheckStage(effective);
  if (stage === undefined)
    throw new LookupError(
      `${entry.name} has no stage that checks a merged change (x-ofs.checkMerged): docs/review.md, "An agent that checks after the merge", has one to copy into factory.yaml`,
    );
  return stage.name;
}

/** Every stage of the blueprint, nested scopes included. */
export const stagesOf = ({ blueprint }: EffectiveFactory): string[] =>
  blueprint === undefined ? [] : [...stageNames(blueprint.root, new Set())];

/**
 * Whether an automation's tasks propose an improvement for what its `watch` finds in the log. Only
 * a loop's do: a loop is on only where its file says so, and a proposal has a person behind it.
 */
export const proposesFor = (
  effective: EffectiveFactory,
  {
    loop,
    stage,
    watch,
  }: Pick<PollTrigger, "stage" | "watch"> & { loop?: string },
): boolean =>
  loop !== undefined &&
  watch !== undefined &&
  stage !== undefined &&
  changeStage(effective)?.name === stage;

/**
 * Why a task an automation starts, which has no criteria, may not enter at the stage; undefined
 * when it may. One that watches the log may have improvements proposed. The control room asks
 * before a stage is written into an automation's file.
 */
export function stageRefusal(
  factory: In,
  stage: string,
  watches = false,
): string | undefined {
  if (watches && stage === changeStage(factory.effective)?.name)
    return undefined;
  try {
    refuseEntry(factory, stage, stagesOf(factory.effective));
    entryStageOf(factory, { entryStage: stage });
    return undefined;
  } catch (error) {
    if (error instanceof LookupError) return error.message;
    throw error;
  }
}
