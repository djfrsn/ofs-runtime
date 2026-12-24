/**
 * How far an answer at an open gate can send its task: `GET /api/gate/<id>/run-until`. What each
 * answer does without a target and with each target of `ofs answer --to`, and why a target is
 * refused, in that command's own sentence (`src/exec/run-to-plan.ts`, docs/execution.md, "Running
 * to a checkpoint"). Read from the blueprint the task runs under: it says what the factory's file
 * allows, not what the task will choose.
 */
import { ConfigError } from "../../../exec/config.js";
import { NEXT_STAGE, PULL_REQUEST } from "../../../exec/run-to.js";
import {
  answerWays,
  type AnswerWays,
  type TargetWay,
  type Way,
  type WayStep,
} from "../../../exec/run-to-plan.js";
import { locateGate, LookupError } from "../../../runtime/records.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import type {
  RunUntilAnswerView,
  RunUntilResponse,
  RunUntilStepView,
  RunUntilTargetView,
  RunUntilWayView,
} from "./checkpoint-types.js";

const GATE_ID = /^g-[a-z0-9]{4,16}$/;

const stepView = ({ name, kind, does }: WayStep): RunUntilStepView => ({
  name,
  kind,
  does,
});

function wayView(way: Partial<Way>): RunUntilWayView {
  const view: RunUntilWayView = { steps: (way.steps ?? []).map(stepView) };
  if (way.branches === true) view.branches = true;
  return view;
}

function kindOf(to: string): RunUntilTargetView["kind"] {
  if (to === NEXT_STAGE) return "next";
  return to === PULL_REQUEST ? "end" : "checkpoint";
}

function targetView(target: TargetWay): RunUntilTargetView {
  const view: RunUntilTargetView = {
    ...wayView(target),
    to: target.to,
    kind: kindOf(target.to),
  };
  if (target.refused !== undefined) view.refused = target.refused;
  return view;
}

function answerView(ways: AnswerWays): RunUntilAnswerView {
  const view: RunUntilAnswerView = { targets: ways.targets.map(targetView) };
  if (ways.choice !== undefined) view.choice = ways.choice;
  if (ways.ends === true) view.ends = true;
  if (ways.without !== undefined) {
    view.without = wayView(ways.without);
    if (ways.without.standing !== undefined)
      view.without.standing = ways.without.standing;
  }
  return view;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/gate\/(?<gate>[^/]+)\/run-until$/,
    handle: ({ ctx, params }): RunUntilResponse => {
      const id = params["gate"] ?? "";
      if (!GATE_ID.test(id)) throw new HttpError(400, "not a gate id");
      let found: ReturnType<typeof locateGate>;
      try {
        found = locateGate(ctx.home, id);
      } catch (error) {
        if (error instanceof LookupError)
          throw new HttpError(404, error.message);
        throw error;
      }
      const { store, gate } = found;
      if (gate.status !== "open")
        return { gate: gate.gate, none: "This gate is answered.", answers: [] };
      try {
        const read = answerWays(store, gate);
        return "problem" in read
          ? { gate: gate.gate, none: read.problem, answers: [] }
          : { gate: gate.gate, answers: read.ways.map(answerView) };
      } catch (error) {
        // A factory's file this version cannot read is said, not served as a failure.
        if (error instanceof ConfigError)
          return { gate: gate.gate, none: error.message, answers: [] };
        throw error;
      }
    },
  },
];
