/**
 * A work source: where the items a poll trigger starts tasks for come from, and the claim on one
 * of them (docs/execution.md, "Work sources and the claim"). The runtime knows no tracker and no
 * forge. A source is commands of the factory's own files, each run like a command stage's and
 * answering in JSON on standard output:
 *
 * - `x-ofs.poll.run` **lists** the items (`poll-items.ts`).
 * - `x-ofs.poll.claim` **claims** one item for this runtime in the place the items come from,
 *   where every other runtime polling that place sees it. It is optional: without it nothing is
 *   claimed, and a poll behaves as it did before claims.
 *
 * What came of a task is written back by a step of `x-ofs.finally`, which runs at every end.
 *
 * A claim is asked for again at each poll until the item's task exists, so the command must give
 * the same answer to the claimant that already holds the item: a runtime that died between its
 * claim and its `task.created` then starts the task, once.
 */
import { ticketKeyProblem } from "../deliver/tracker.js";
import { claimedBranchName } from "../exec/task-branch.js";
import type { CommandResult } from "../exec/commands.js";
import type { PollSkipped } from "../exec/poll-types.js";
import { z } from "zod";
import type { PollItem } from "./poll-items.js";

/** Longest name of a claim's holder, in characters: it is printed on one line. */
const MAX_HOLDER_CHARS = 200;

/** The item is this runtime's, or another holds it. */
export type ClaimAnswer =
  | { claimed: true }
  | { claimed: false; by: string; since?: string };

/** What a claim command is told, as variables of its environment. */
export interface ClaimRequest {
  /** Who claims: the person's name on this machine and this runtime's own word, `name/r-word`. */
  claimant: string;
  item: PollItem;
  /** The branch the item's task will be on, the same for every runtime. */
  branch: string;
}

/** The claim could not be made or its answer not read: the item starts nothing at this poll. */
class ClaimError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaimError";
  }
}

/** The variables of every command of a source that has a claim. */
export function sourceEnv(claimant: string): NodeJS.ProcessEnv {
  return { OFS_CLAIMANT: claimant };
}

/** The variables of one claim. */
export function claimEnv(request: ClaimRequest): NodeJS.ProcessEnv {
  return {
    ...sourceEnv(request.claimant),
    OFS_ITEM_KEY: request.item.key,
    OFS_ITEM_TICKET: request.item.ticket ?? "",
    OFS_ITEM_BRANCH: request.branch,
  };
}

/**
 * The branch of the task of a claimed item. The item must carry a ticket: it is the one name
 * every runtime derives the same branch from.
 */
export function claimBranch(item: PollItem): string {
  if (item.ticket === undefined)
    throw new ClaimError(
      "the item has no `ticket`, and an item that is claimed needs one: its task's branch is ofs/<ticket> on every runtime",
    );
  const problem = ticketKeyProblem(item.ticket);
  if (problem !== undefined)
    throw new ClaimError(
      `ticket ${JSON.stringify(item.ticket)} is not a ticket key: ${problem}`,
    );
  return claimedBranchName(item.ticket);
}

/** One line of plain text a person can read in a list; undefined for none. */
function oneLine(value: string | undefined): string | undefined {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return text === "" ? undefined : text.slice(0, MAX_HOLDER_CHARS);
}

/** What a claim command prints; other fields are not read. */
const answerSchema = z.object({
  claimed: z.boolean(),
  by: z.string().optional(),
  since: z.string().optional(),
});

/**
 * The answer a claim command gave. Its output is data and never an instruction: one JSON object
 * with `claimed`, and for a claim another holds `by` and optionally `since`. Anything else, a
 * non-zero exit and a timeout are a `ClaimError`: a claim nobody can read is not a claim.
 */
export function claimAnswer(
  result: CommandResult,
  timeoutMs: number,
): ClaimAnswer {
  if (result.timedOut)
    throw new ClaimError(
      `the claim command timed out after ${timeoutMs / 1000}s`,
    );
  if (result.exitCode !== 0)
    throw new ClaimError(
      result.exitCode === null
        ? "the claim command did not run to its end"
        : `the claim command exited with code ${result.exitCode}`,
    );
  let value: unknown;
  try {
    value = JSON.parse((result.stdout?.text ?? "").trim());
  } catch {
    throw new ClaimError("the claim command did not print one JSON object");
  }
  const answer = answerSchema.safeParse(value).data;
  if (answer === undefined)
    throw new ClaimError(
      "the claim command's answer is not an object with `claimed` (true or false) and, when false, `by` (a string)",
    );
  if (answer.claimed) return { claimed: true };
  const by = oneLine(answer.by);
  if (by === undefined)
    throw new ClaimError(
      "the claim command's answer says the item is not claimed here and does not say `by` whom",
    );
  const since = oneLine(answer.since);
  return since === undefined
    ? { claimed: false, by }
    : { claimed: false, by, since };
}

/** A claim another holds, as the poll's record keeps it. */
export function skippedOf(
  key: string,
  answer: Extract<ClaimAnswer, { claimed: false }>,
): PollSkipped {
  const skipped: PollSkipped = { key, by: answer.by };
  if (answer.since !== undefined) skipped.since = answer.since;
  return skipped;
}

/** `issue-3 (claimed by sam since …)`, for a line of `ofs start` and of `ofs triggers`. */
export function skippedText(skipped: PollSkipped): string {
  const since = skipped.since === undefined ? "" : ` since ${skipped.since}`;
  return `${skipped.key} (claimed by ${skipped.by}${since})`;
}
