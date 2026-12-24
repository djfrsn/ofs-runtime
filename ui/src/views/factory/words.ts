/**
 * The map's words, in one place: a stage's title, what it runs
 * on, how a gate opens, and the whole name a screen reader hears on a stage box; and its
 * addresses and paths.
 */
import type {
  MapEdgeView,
  MapGateView,
  MapStageView,
} from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";

/** How a gate opens, in words. */
export function gateOpening(gate: MapGateView): string {
  if (gate.opens === "when")
    return "opens when the scope worker decides the condition holds";
  if (gate.opens === "openIf") return "opens when a command exits 0";
  if (gate.opens === "requested") return "opens only when the agent asks";
  return "always opens";
}

/** `implement`, or `implement (Implement the change)` when the stage has a display name. */
export function stageTitle(stage: MapStageView): string {
  return stage.displayName !== undefined && stage.displayName !== stage.name
    ? `${stage.name} (${stage.displayName})`
    : stage.name;
}

/** "claude-code · fixture-model", with the reasoning level when there is one. */
export function runsOn(item: {
  readonly adapter: string;
  readonly model: string;
  readonly reasoningLevel?: string;
}): string {
  const level =
    item.reasoningLevel === undefined ? "" : ` · ${item.reasoningLevel}`;
  return `${item.adapter} · ${item.model}${level}`;
}

/** "goes to review when …", or "goes to review" for an unconditional transition. */
function goesTo(edge: MapEdgeView): string {
  return edge.when === undefined
    ? `goes to ${edge.to}`
    : `goes to ${edge.to} when ${edge.when}`;
}

/**
 * What a screen reader hears when it reaches a stage box. It begins with the text drawn in the
 * box, so the name matches what a person sees, and goes on with the whole of what the box had to
 * clip and with every transition out of the stage.
 */
export function stageLabel(
  drawn: readonly string[],
  stage: MapStageView | undefined,
): string {
  const start = drawn.join(" ");
  if (stage === undefined) return `${start}. Opens its definition.`;
  const bits = [
    `stage ${stageTitle(stage)}`,
    stage.kind === "scope" ? "a scope" : "",
    stage.reviewers !== undefined
      ? `worker ${stage.worker}; the review policy chooses the reviewer for each task`
      : `worker ${stage.worker} on ${stage.adapter} ${stage.model}`,
    stage.session === "child"
      ? "run of its own"
      : "in the run of the worker that drives the scope",
    `at most ${plural(stage.maxVisits, "visit")}`,
    stage.to.map(goesTo).join("; "),
  ];
  return `${start}. ${bits.filter((bit) => bit !== "").join(", ")}. Opens its definition.`;
}

/** The label of a box with the tasks that are at its stage now. */
export function liveLabel(base: string, here: number): string {
  return here > 0 ? `${base} ${plural(here, "task")} here now.` : base;
}

/** The address of a factory's map, with the open stage; ids are encoded. */
export function mapAddress(factoryId: string, stage: string | null): string {
  const query = stage === null ? "" : `?stage=${encodeURIComponent(stage)}`;
  return `#/factory/${encodeURIComponent(factoryId)}${query}`;
}

/**
 * Where a factory's tasks are (`/api/factory/<id>/live`), or with `?stage=` that stage's recent
 * visits as well; ids are encoded.
 */
export function livePath(factoryId: string, stage: string | null): string {
  const query = stage === null ? "" : `?stage=${encodeURIComponent(stage)}`;
  return `/api/factory/${encodeURIComponent(factoryId)}/live${query}`;
}

/** The path of a factory's poll triggers. */
export function triggersPath(factoryId: string): string {
  return `/api/factory/${encodeURIComponent(factoryId)}/triggers`;
}

/** The live layer waits this long after an event of its factory and reloads once for all of them. */
export const LIVE_DEBOUNCE_MS = 250;

/** The address of a task's page. */
export function taskAddress(taskId: string): string {
  return `#/task/${encodeURIComponent(taskId)}`;
}
