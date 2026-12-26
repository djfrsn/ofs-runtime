/**
 * Where on a task's path stands what is of a stage without a step there: a stage that holds others,
 * and a small step that is folded into the one before it (`small-steps.ts`).
 */
import type { PathMarks } from "./checkpoint-read.ts";
import type { BlueprintData } from "./reads.ts";

/** The stage that holds each stage, where the blueprint says it. */
type Holders = ReadonlyMap<string, string>;

export const holdersOf = (blueprint: BlueprintData | null): Holders =>
  new Map(
    (blueprint?.scopes ?? []).flatMap(({ name, stages }) =>
      stages.map((stage): [string, string] => [stage, name]),
    ),
  );

/** How many levels `stage` is inside `scope`; 0 where it is not in it. */
function levelsInside(stage: string, scope: string, holders: Holders): number {
  const seen = new Set<string>();
  for (
    let at = holders.get(stage);
    at !== undefined && !seen.has(at);
    at = holders.get(at)
  ) {
    seen.add(at);
    if (at === scope) return seen.size;
  }
  return 0;
}

/** The last of `stages` that is inside `scope`, at any depth. */
export const lastInside = (
  scope: string,
  stages: readonly string[],
  holders: Holders,
): string | undefined =>
  stages.findLast((stage) => levelsInside(stage, scope, holders) > 0);

type Checkpoint = PathMarks["checkpoints"][number];

/**
 * The checkpoints after each step. One of a stage that holds others stands after the last step in
 * it, and one of a small step after the step that is folded into; so does one of a stage that holds
 * small steps alone. Where the task stopped is always
 * on the path, after a step it went through; any other checkpoint of a stage the path does not have
 * is left out.
 */
export function placeCheckpoints(
  checkpoints: PathMarks["checkpoints"],
  path: {
    readonly ran: readonly string[];
    readonly next: readonly string[];
    readonly holders: Holders;
    /** The step each small step is folded into, by their stages. */
    readonly foldedInto: ReadonlyMap<string, string>;
  },
): ReadonlyMap<string, readonly Checkpoint[]> {
  const { ran, next, holders, foldedInto } = path;
  const all = [...ran, ...next];
  const stepOf = ({ stage, did }: Checkpoint): string | undefined => {
    if (all.includes(stage)) return stage;
    const into = foldedInto.get(stage);
    if (into !== undefined) return into;
    if (did === "stopped") return lastInside(stage, ran, holders) ?? ran.at(-1);
    const small = lastInside(stage, [...foldedInto.keys()], holders);
    return lastInside(stage, all, holders) ?? foldedInto.get(small ?? "");
  };
  /** After a step first its own, then that of a small step after it, then from the inside out. */
  const rank = (step: string, { stage }: Checkpoint) =>
    stage === step ? 0 : 1 + levelsInside(step, stage, holders);
  const placed = new Map<string, readonly Checkpoint[]>();
  for (const one of checkpoints) {
    const step = stepOf(one);
    if (step === undefined) continue;
    placed.set(
      step,
      [...(placed.get(step) ?? []), one].toSorted(
        (a, b) => rank(step, a) - rank(step, b),
      ),
    );
  }
  return placed;
}
