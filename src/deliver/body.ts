/**
 * The description of one delivery and the file `gh` reads it from (docs/delivery.md): the events
 * it is built from, the whole body, and where it is written.
 *
 * Kept apart from `deliver.ts` so that file stays small. The events are the task's log followed by
 * the events of the step that is not stored yet, because the test plan is built from what the
 * runtime ran on the delivered commit, and that is part of this very step.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { NewEvent, OfsEvent } from "../exec/events.js";
import { slugify, type FactoryPaths } from "../exec/home.js";
import { logTextOf, withoutLogText } from "../exec/log-evidence.js";
import type { Stage } from "../model/types.js";
import { composeDescription, type DeliverOutputs } from "./compose.js";
import { logTextProblem } from "./held-text.js";
import type { DeliverSpec } from "./settings.js";
import type { StackPullRequest } from "./stack.js";
import { taskTicket } from "./state.js";
import { runtimeMerges } from "./sync-log.js";
import {
  stopped,
  type DeliveryTarget,
  type RunTool,
  type Step,
} from "./target.js";
import type { LogEvent } from "./test-plan.js";
import type { Tracker } from "./tracker.js";

/** What a description is built from; the ask of one delivery fits it. */
export interface BodyAsk {
  paths: FactoryPaths;
  taskId: string;
  stage: Stage;
  visit: number;
  spec: DeliverSpec;
  events: readonly OfsEvent[];
  pending: readonly NewEvent[];
  tracker?: Tracker | undefined;
}

/** The folder of this delivery's own files, which only the runtime and `gh` read. */
export function deliverDir(ask: BodyAsk): string {
  const dir = join(ask.paths.dir, "deliver", slugify(ask.taskId));
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** The description of this delivery, written where only the runtime and `gh` read it. */
export function writeBodyFile(ask: BodyAsk, body: string): string {
  const path = join(
    deliverDir(ask),
    `${slugify(ask.stage.name)}-${ask.visit}.md`,
  );
  writeFileSync(path, body);
  return path;
}

/** The events the description and the artifacts are built from: the log and this step's events. */
export function logEvents(ask: BodyAsk): LogEvent[] {
  const pending = ask.pending.map((event) => {
    const stage = event.context?.stage;
    return stage === undefined
      ? { type: event.type, payload: event.payload }
      : { type: event.type, stage, payload: event.payload };
  });
  return [...ask.events, ...pending];
}

/**
 * The runtime's merges the delivered commit holds: each one git finds in its history. A merge the
 * branch was never moved to, or that a later change of the branch left out, is not one of them,
 * and neither is one git could not answer for.
 */
async function mergesIn(
  merges: readonly string[],
  commit: string,
  tool: { git: string; dir: string; run: RunTool },
): Promise<Set<string>> {
  const held = new Set<string>();
  for (const merge of merges) {
    const r = await tool.run(
      tool.git,
      ["-C", tool.dir, "merge-base", "--is-ancestor", merge, commit],
      tool.dir,
    );
    if (r.code === 0) held.add(merge);
  }
  return held;
}

/**
 * The whole description of this delivery, or the problem that fails the stage's attempt: its key
 * functions checked now, its text rendered later from the log, this step's events and any `more`
 * the step adds after the check (the last look before the push), with no git in between.
 */
export async function describe(
  ask: BodyAsk,
  outputs: DeliverOutputs,
  target: DeliveryTarget,
  input: {
    commit: string;
    git: string;
    run: RunTool;
    /** The pull request this one is stacked on, when it is stacked on one. */
    stackedOn: StackPullRequest | undefined;
  },
): Promise<Step<{ render: (more: readonly NewEvent[]) => string }>> {
  const on = input.stackedOn;
  const heldMerges = await mergesIn(
    runtimeMerges(logEvents(ask)),
    input.commit,
    { git: input.git, dir: target.dir, run: input.run },
  );
  const composed = await composeDescription({
    heldMerges,
    stackedOn:
      on === undefined ? undefined : { url: on.url, number: on.number },
    taskId: ask.taskId,
    stage: ask.stage.name,
    outputs,
    ticket: taskTicket(ask.events),
    tracker: ask.tracker,
    review: ask.spec.review,
    taskTag: ask.spec.taskTag,
    dir: target.dir,
    repo: target.repo,
    commit: input.commit,
    git: input.git,
    run: input.run,
  });
  if (stopped(composed)) return composed;
  const held = await logTextProblem({
    events: ask.events,
    pending: ask.pending,
    outputs,
    dir: target.dir,
    commit: input.commit,
    git: input.git,
    run: input.run,
  });
  if (held !== undefined) return { problem: held };
  // The review section repeats a reviewer, who may quote the request: such a line is replaced.
  const log = logTextOf(ask.events);
  return {
    render: (more) =>
      withoutLogText(
        log,
        composed.render(
          logEvents({ ...ask, pending: [...ask.pending, ...more] }),
        ),
      ),
  };
}
