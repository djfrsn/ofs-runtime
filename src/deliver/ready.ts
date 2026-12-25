/**
 * Marking a draft pull request ready for review (`x-ofs.deliver.ready`, docs/delivery.md).
 *
 * A factory that posts its reviews on the pull request delivers a draft after `implement`, reviews
 * it and posts; the delivery that follows an approving review publishes that pull request. Whether
 * the review approved is read from the task's **log**, never from a file or an output an agent can
 * write (decision 355).
 */
import { z } from "zod";
import type { OfsEvent } from "../exec/events.js";
import { reviewStagesOf } from "../review/rounds.js";
import { lastingFix } from "./lasting.js";
import { repoArgs } from "./pr.js";
import { tail } from "./programs.js";
import type { DeliveryTarget, RunTool, Step } from "./target.js";

/** The one field of a review result this step reads, parsed where it enters from the log. */
const Verdict = z.object({
  verdict: z.enum(["approved", "changes_requested"]),
});

/**
 * Whether the last review a review stage of the task recorded approved the change. Every review
 * stage writes a `risk.computed`, so the log alone says which of its stages are reviews
 * (`reviewStagesOf`), and the verdict is the one their accepted outputs carry.
 */
function reviewApproved(events: readonly OfsEvent[]): boolean {
  const stages = new Set(reviewStagesOf(events));
  let approved = false;
  for (const event of events) {
    if (event.type !== "output.accepted") continue;
    if (event.stage === undefined || !stages.has(event.stage)) continue;
    const parsed = Verdict.safeParse(event.payload.outputs);
    if (parsed.success) approved = parsed.data.verdict === "approved";
  }
  return approved;
}

/**
 * Marks the pull request ready when the stage asked for it, it is a draft, and the task's log
 * holds an approving review. Nothing happens otherwise, and a pull request that is already open
 * for review is left alone.
 */
export async function markReady(input: {
  gh: string;
  target: DeliveryTarget;
  number: number;
  /** Whether the pull request is a draft at this moment. */
  draft: boolean;
  asked: boolean;
  events: readonly OfsEvent[];
  run: RunTool;
}): Promise<Step<{ readied: boolean }>> {
  const { gh, target, number, run } = input;
  if (!input.asked || !input.draft) return { readied: false };
  if (!reviewApproved(input.events)) return { readied: false };
  const result = await run(
    gh,
    ["pr", "ready", ...repoArgs(target), String(number)],
    target.dir,
  );
  if (result.code !== 0) {
    const fix = lastingFix(result);
    return {
      problem: {
        cause: "gh-failed",
        reason: `gh pr ready ${number} failed, so the pull request is still a draft: ${tail(`${result.stdout}\n${result.stderr}`)}${fix === undefined ? "" : `; ${fix}`}`,
        lasts: fix !== undefined,
      },
    };
  }
  return { readied: true };
}
