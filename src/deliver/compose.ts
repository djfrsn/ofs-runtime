/**
 * Putting one description together: the stage's outputs, the key functions checked against the
 * delivered commit, the ticket line, the test plan read from the log and the review section
 * (docs/delivery.md). It runs before anything is pushed, so an entry that does not check out
 * still fails the stage's attempt and is asked again.
 */
import { z } from "zod";
import { deliveryBody, type DeliveryDescription } from "./description.js";
import { checkKeyFunctions } from "./key-functions.js";
import { reviewSection } from "./review-section.js";
import { testPlan, type LogEvent } from "./test-plan.js";
import type { RunTool, Step } from "./target.js";
import { ticketLine, type Tracker } from "./tracker.js";

/**
 * The outputs a delivering stage returns (`DELIVER_OUTPUT_SCHEMA` already checked their shape and
 * their limits; this is the reader that refuses to guess).
 */
export const DeliverOutputs = z.looseObject({
  title: z.string().min(1),
  summary: z.string().min(1),
  approach: z.string().min(1),
  keyFunctions: z.array(
    z.looseObject({
      path: z.string().min(1),
      name: z.string().min(1),
      why: z.string().min(1),
    }),
  ),
});

export type DeliverOutputs = z.infer<typeof DeliverOutputs>;

/** What one description is built from. */
export interface ComposeInput {
  taskId: string;
  stage: string;
  outputs: DeliverOutputs;
  /** The task's events in log order, the pending events of this step included. */
  events: readonly LogEvent[];
  /** The ticket key of the task, from its log. */
  ticket?: string | undefined;
  /** The tracker the factory names, when it names one. */
  tracker?: Tracker | undefined;
  /**
   * The pull request this one is stacked on, from the parent's `deliver.pull_request` event;
   * absent for a task that is on top of none, or whose parent has no open pull request.
   */
  stackedOn?: { url: string; number: number } | undefined;
  /** Close the description with the outcome of the factory's own review. */
  review: boolean;
  /** The worktree of the task, `host/owner/name` of the remote, and the commit being delivered. */
  dir: string;
  repo?: string | undefined;
  commit: string;
  git: string;
  run: RunTool;
}

/** The description of one delivery, or the problem that fails the stage's attempt. */
export async function composeDescription(
  input: ComposeInput,
): Promise<Step<{ body: string }>> {
  const checked = await checkKeyFunctions({
    entries: input.outputs.keyFunctions,
    git: input.git,
    dir: input.dir,
    commit: input.commit,
    run: input.run,
  });
  if ("problems" in checked) {
    return {
      problem: {
        cause: "bad-key-functions",
        reason: `stage ${input.stage} named key functions the delivered commit does not hold, so the pull request would point a reader at nothing: ${checked.problems.join("; ")}`,
      },
    };
  }
  const description: DeliveryDescription = {
    taskId: input.taskId,
    summary: input.outputs.summary,
    approach: input.outputs.approach,
    keyFunctions: checked,
    commit: input.commit,
    testPlan: testPlan(input.events, input.commit),
  };
  if (input.repo !== undefined) description.repo = input.repo;
  const ticket = ticketLine(input.ticket, input.tracker);
  if (ticket !== undefined) description.ticket = ticket;
  // The runtime's own line, from the log: no agent supplies which pull request this one is on.
  if (input.stackedOn !== undefined)
    description.stackedOn = `Stacked on [#${input.stackedOn.number}](${input.stackedOn.url}).`;
  const review = reviewSection(input.events, input.review);
  if (review !== undefined) description.review = review;
  return { body: deliveryBody(description) };
}
