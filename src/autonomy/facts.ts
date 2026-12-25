/**
 * Step 1 of a policy: the facts it requires, computed from the task's events and nothing else.
 * Their details are the runtime's own words; a judge reads them, so no agent's text is in them.
 */
import { z } from "zod";
import { isCheckRun } from "../exec/check-runs.js";
import type { OfsEvent } from "../exec/events.js";
import { proofSummary } from "../proof/summary.js";
import { reviewStagesOf } from "../review/rounds.js";
import type { AutonomyFact, RequireFact } from "./types.js";

type Finding = Omit<AutonomyFact, "name">;

/** Every check of the task passed the first time it ran: at least one ran and none failed. */
function checksPassed(events: readonly OfsEvent[]): Finding {
  const runs = events.filter(isCheckRun);
  if (runs.length === 0)
    return { holds: false, detail: "the log holds no check run" };
  const failed = runs.filter((e) => !e.payload.passed);
  const [first] = failed;
  if (first === undefined)
    return {
      holds: true,
      detail: `${runs.length} check run${runs.length === 1 ? "" : "s"}, none failed`,
    };
  return {
    holds: false,
    detail: `${failed.length} of ${runs.length} check runs failed, the first one in stage ${first.stage ?? "?"}`,
  };
}

/** The runtime proved every criterion of the approved plan, on the task's last commit, with no tamper flag. */
function criteriaProven(events: readonly OfsEvent[]): Finding {
  const proof = proofSummary(events);
  if (proof.plan === null)
    return { holds: false, detail: "the task has no proof plan" };
  if (!proof.plan.approved)
    return { holds: false, detail: "the proof plan is not approved" };
  const total = proof.criteria.length;
  const open = proof.criteria.filter((c) => c.status !== "passed");
  if (open.length > 0)
    return {
      holds: false,
      detail: `${open.length} of ${total} criteria are not proven`,
    };
  if (proof.tamper.length > 0)
    return {
      holds: false,
      detail: `${proof.tamper.length} tamper flags on test files of the proofs`,
    };
  // What `notProven` still says then is that commits came after the evidence.
  if (!proof.allProven || proof.notProven.length > 0)
    return {
      holds: false,
      detail: "the evidence is not of the task's last commit",
    };
  return { holds: true, detail: `${total} of ${total} criteria are proven` };
}

const ReviewResult = z.object({
  verdict: z.string(),
  skipped: z.boolean().optional(),
});

/** Why a review stage's last result is no approval of the task's change; undefined when it is one. */
function reviewProblem(
  events: readonly OfsEvent[],
  stage: string,
): string | undefined {
  const last = events.findLastIndex(
    (e) => e.type === "output.accepted" && e.stage === stage,
  );
  const event = events[last];
  if (event?.type !== "output.accepted")
    return `review stage ${stage} has no result`;
  const result = ReviewResult.safeParse(event.payload.outputs);
  if (!result.success)
    return `the result of review stage ${stage} is not a review's`;
  if (result.data.skipped === true) return `review stage ${stage} was skipped`;
  if (result.data.verdict !== "approved")
    return `review stage ${stage} asked for changes`;
  const later = events
    .slice(last + 1)
    .some((e) => e.type === "workspace.committed" && e.stage !== stage);
  return later
    ? `work was committed after review stage ${stage} approved`
    : undefined;
}

/** Every review stage the task entered approved the change as it is now; a skipped review did not. */
function reviewApproved(events: readonly OfsEvent[]): Finding {
  const stages = reviewStagesOf(events);
  if (stages.length === 0)
    return { holds: false, detail: "the task had no review" };
  for (const stage of stages) {
    const problem = reviewProblem(events, stage);
    if (problem !== undefined) return { holds: false, detail: problem };
  }
  return {
    holds: true,
    detail: `approved by review stage ${stages.join(", ")}`,
  };
}

/** No stage was entered a second time. */
function noRework(events: readonly OfsEvent[]): Finding {
  const again = events
    .filter((e) => e.type === "visit.counted")
    .findLast((e) => e.payload.visit > 1);
  if (again === undefined)
    return { holds: true, detail: "every stage was entered once" };
  return {
    holds: false,
    detail: `stage ${again.stage ?? "?"} was entered ${again.payload.visit} times`,
  };
}

const FACTS = {
  "checks-passed-first-run": checksPassed,
  "criteria-proven": criteriaProven,
  "review-approved": reviewApproved,
  "no-rework": noRework,
} satisfies Record<RequireFact, (events: readonly OfsEvent[]) => Finding>;

/** The required facts, in the policy's order, as the events say them. */
export function requiredFacts(
  require: readonly RequireFact[],
  events: readonly OfsEvent[],
): AutonomyFact[] {
  return require.map((name) => ({ name, ...FACTS[name](events) }));
}
