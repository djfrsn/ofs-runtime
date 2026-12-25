/**
 * `GET /api/task/<id>/steps-ahead`: the stages a task goes through from where it is when nothing
 * goes wrong, from the blueprint the task runs under (the runtime's copy of it) and its log. How
 * that is read is in `steps-walk.ts`.
 */
import { ConfigError } from "../../../exec/config.js";
import { edgeFacts } from "../../../exec/edge-output.js";
import { factoryCopy } from "../../../exec/factory-copy.js";
import { factoryState } from "../../../exec/factory-digest.js";
import { BlueprintIndex } from "../../../exec/graph.js";
import { phaseStage } from "../../../exec/position.js";
import { TERMINAL_STATUSES } from "../../../exec/store.js";
import type { UiContext } from "../context.js";
import type { Route } from "../routes.js";
import type { TaskStepsAheadResponse } from "./steps-ahead-types.js";
import { stepsAhead } from "./steps-walk.js";
import { findTask } from "./task.js";

function stepsOf(ctx: UiContext, taskId: string): TaskStepsAheadResponse {
  const { store, task } = findTask(ctx, taskId);
  if (TERMINAL_STATUSES.includes(task.status))
    return { steps: [], ends: { kind: "ended" } };
  const { phase, stack } = store.getPosition(task.id);
  // A stage that is about to be entered is the first step ahead.
  const at = phase.kind === "enter" ? undefined : phaseStage(phase);
  const answer = { ...(at !== undefined && { at }) };
  const unread = { ...answer, steps: [], ends: { kind: "unread" } } as const;
  const { digest } = factoryState(store, task.id);
  const blueprint =
    digest === undefined ? undefined : factoryCopy(store, digest)?.blueprint;
  if (blueprint === undefined) return { ...unread, steps: [] };
  try {
    return {
      ...answer,
      ...stepsAhead({
        graph: new BlueprintIndex(blueprint),
        facts: edgeFacts(store, task.id),
        phase,
        scopes: stack.map(({ scope }) => scope),
        started: store
          .eventsOf(task.id, ["stage.started"])
          .flatMap(({ stage }) => stage ?? []),
      }),
    };
  } catch (error) {
    // A setting this version cannot read is said, not served as a failure.
    if (error instanceof ConfigError) return { ...unread, steps: [] };
    throw error;
  }
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/steps-ahead$/,
    handle: ({ ctx, params }) => stepsOf(ctx, params["task"] ?? ""),
  },
];
