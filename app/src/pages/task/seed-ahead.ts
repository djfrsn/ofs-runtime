/** What is ahead of a made-up task, as the server reads it from the blueprint. */
import type { TaskStepsAheadResponse } from "../../../../src/ui/server/api/steps-ahead-types.ts";
import type { MapData } from "./reads.ts";
import type { TaskDetailView } from "./seed-types.ts";

const ENDED = new Set(["completed", "failed", "cancelled"]);

/** The stages of a map that hold no others, in the order a task goes through them. */
function orderOf({ blueprint }: MapData): readonly string[] {
  const scopes = new Map(
    blueprint?.scopes.map(({ name, stages }) => [name, stages]),
  );
  const inside = (name: string): readonly string[] =>
    scopes.get(name)?.flatMap(inside) ?? [name];
  return blueprint ? inside("root") : [];
}

/** What is ahead of a task when nothing goes wrong; at a stage its map does not have, unknown. */
export function aheadOf(
  { status, position, stageVisits }: TaskDetailView,
  map: MapData,
): TaskStepsAheadResponse {
  if (ENDED.has(status)) return { steps: [], ends: { kind: "ended" } };
  const { stage } = position;
  const order = orderOf(map);
  const at = stage === undefined ? 0 : order.indexOf(stage);
  if (at === -1) return { steps: [], ends: { kind: "unread" } };
  const isEntered = stageVisits.at(-1)?.stage === stage;
  return {
    ...(stage !== undefined && isEntered && { at: stage }),
    steps: order
      .slice(isEntered && stage !== undefined ? at + 1 : at)
      .map((name) => ({ stage: name })),
    ends: { kind: "end" },
  };
}
