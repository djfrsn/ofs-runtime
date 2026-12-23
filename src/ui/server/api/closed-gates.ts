/**
 * The gates of a task that did not open: `GET /api/task/<id>/closed-gates`. A gate with
 * `x-ofs.openIf` or a `when` is evaluated when its stage completes, and the executor records the
 * result as `gate.evaluated`; with `open: false` the task goes on and no gate is opened, so nothing
 * else in the log or in the task's answer says that a gate stood there (docs/execution.md).
 *
 * Read by type, so a long task costs no more than its gate decisions.
 */
import type { VisitEvent } from "../../../numbers/index.js";
import { fieldsOf, finiteOf, textOf } from "../../../numbers/payload.js";
import { readEventBody } from "../event-body.js";
import type { Route } from "../routes.js";
import type {
  ClosedGatesResponse,
  ClosedGateView,
} from "./closed-gates-types.js";
import { findTask } from "./task.js";

/** The event type this read folds. */
const EVALUATED = "gate.evaluated";

/** The gate of one event, when the event says that it stayed closed and how that was decided. */
export function closedGateOf(event: VisitEvent): ClosedGateView | undefined {
  if (event.type !== EVALUATED) return undefined;
  const payload = fieldsOf(event.payload);
  const gate = textOf(payload["gate"]);
  const how = payload["how"];
  // An unconditional gate always opens; a kind this version does not know is not guessed at.
  if (payload["open"] !== false || gate === undefined) return undefined;
  if (how !== "openIf" && how !== "model") return undefined;
  const view: ClosedGateView = { gate, how, at: event.time };
  if (event.stage !== undefined) view.stage = event.stage;
  const command = textOf(payload["command"]);
  if (command !== undefined) view.command = command;
  if (how === "openIf") view.exitCode = finiteOf(payload["exitCode"]) ?? null;
  const reason = textOf(payload["reason"]);
  if (reason !== undefined) view.reason = reason;
  return view;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/closed-gates$/,
    handle: ({ ctx, params }): ClosedGatesResponse => {
      const { store, task } = findTask(ctx, params["task"] ?? "");
      const gates: ClosedGateView[] = [];
      for (const row of store.rawTaskEvents(task.id, { types: [EVALUATED] })) {
        const event = readEventBody(row.body);
        const gate = event === undefined ? undefined : closedGateOf(event);
        if (gate !== undefined) gates.push(gate);
      }
      return { gates };
    },
  },
];
