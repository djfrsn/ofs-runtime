/**
 * The timeline's groups: the task's start, then one per `stage.started` (a stage entered twice
 * has two groups), and the scoring after the run (judges' turns and scores). Ported from
 * `src/ui/web/timeline.ts`. Keys follow the order of the groups, so a reload that adds events
 * keeps every group's key, and with it what the reader opened inside it.
 */
import { z } from "zod";
import type { EventView } from "../../../../src/ui/server/api-types.ts";
import { count, lenient, text } from "./payload.ts";

type GroupKind = "task" | "stage" | "scoring";

export interface Group {
  readonly key: string;
  readonly kind: GroupKind;
  readonly stage: string | undefined;
  readonly visit: number | undefined;
  readonly worker: string | undefined;
  readonly mode: string | undefined;
  readonly events: EventView[];
}

const stageStarted = lenient(z.object({ visit: count, mode: text }));
const turnKind = lenient(z.object({ kind: text }));

function isScoring(event: EventView): boolean {
  if (event.type.startsWith("score.")) return true;
  const turn = event.type === "turn.started" || event.type === "turn.completed";
  return turn && turnKind.parse(event.payload).kind === "judge";
}

function newGroup(
  index: number,
  kind: GroupKind,
  event: EventView | null,
): Group {
  if (event === null) {
    return {
      key: `g${index}`,
      kind,
      stage: undefined,
      visit: undefined,
      worker: undefined,
      mode: undefined,
      events: [],
    };
  }
  const payload = stageStarted.parse(event.payload);
  return {
    key: `g${index}`,
    kind,
    stage: event.stage,
    visit: payload.visit,
    worker: event.worker,
    mode: payload.mode,
    events: [],
  };
}

/** Splits the events, in log order, into groups. */
export function groupEvents(events: readonly EventView[]): Group[] {
  const groups: Group[] = [];
  for (const event of events) {
    let group = groups.at(-1);
    if (event.type === "stage.started") {
      group = newGroup(groups.length, "stage", event);
      groups.push(group);
    } else if (isScoring(event) && group?.kind !== "scoring") {
      group = newGroup(groups.length, "scoring", null);
      groups.push(group);
    } else if (group === undefined) {
      group = newGroup(0, "task", null);
      groups.push(group);
    }
    group.events.push(event);
  }
  return groups;
}
