/**
 * The map's words, in one place, as the current page says them: a stage's title, what it runs
 * on, how a gate opens, and the whole name a screen reader hears on a stage box.
 */
import type {
  MapEdgeView,
  MapGateView,
  MapStageView,
} from "../../../../src/ui/web/api-types.ts";
import { plural } from "../../format.ts";

/** How a gate opens, in words. */
export function gateOpening(gate: MapGateView): string {
  if (gate.opens === "when")
    return "opens when the scope worker decides the condition holds";
  if (gate.opens === "openIf") return "opens when a command exits 0";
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

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** A local date and time to the second, "2026-03-08 09:15:04", as the current page's `stamp`. */
export function stamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return `${date} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** The address of a task's page. */
export function taskAddress(taskId: string): string {
  return `#/task/${encodeURIComponent(taskId)}`;
}
