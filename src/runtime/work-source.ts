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
import type { PollClaims, PollSkipped } from "../exec/poll-types.js";
import { z } from "zod";
import type { PollItem } from "./poll-items.js";

/** Longest name of a claim's holder, in characters: it is printed on one line. */
const MAX_HOLDER_CHARS = 200;

/** Who held an item before a claim that took it over, and when that claim had run out. */
export interface ClaimedAfter {
  by: string;
  expired?: string;
}

/** The item is this runtime's (taken over from another, when `after` says so), or another holds it. */
export type ClaimAnswer =
  | { claimed: true; after?: ClaimedAfter }
  | { claimed: false; by: string; since?: string };

/** What a claim command is told, as variables of its environment. */
export interface ClaimRequest {
  /** Who claims: the person's name on this machine and this runtime's own word, `name/r-word`. */
  claimant: string;
  item: Pick<PollItem, "key" | "ticket">;
  /** The branch the item's task will be on, the same for every runtime. */
  branch: string;
  /** How long the claim stands from now, unless it is made again before. */
  leaseSeconds: number;
}

/** The end of a claimed task, as the claim command is told it (`OFS_CLAIM_ACTION=end`). */
export interface ClaimEnd {
  taskId: string;
  /** `completed`, `failed`, `cancelled`, or `resolved` for one whose work was done elsewhere. */
  status: string;
  /** Why it failed or was cancelled; empty otherwise. */
  reason: string;
  /** The address of the pull request the task delivered; empty when it delivered none. */
  pullRequest: string;
}

/** Longest reason an end is told with, in characters. */
const MAX_REASON_CHARS = 1000;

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

/**
 * The variables of one claim. The same call makes a claim and renews one: the command extends the
 * lease of the claimant that holds the item.
 */
export function claimEnv(request: ClaimRequest): NodeJS.ProcessEnv {
  return {
    ...sourceEnv(request.claimant),
    OFS_CLAIM_ACTION: "claim",
    OFS_CLAIM_LEASE_SECONDS: String(request.leaseSeconds),
    OFS_ITEM_KEY: request.item.key,
    OFS_ITEM_TICKET: request.item.ticket ?? "",
    OFS_ITEM_BRANCH: request.branch,
  };
}

/**
 * The variables of the call that tells the source a claimed task ended. What the source does
 * with its claim then is its own: release it, mark the item done, or leave the lease to run out.
 */
export function endEnv(
  request: ClaimRequest,
  end: ClaimEnd,
): NodeJS.ProcessEnv {
  return {
    ...claimEnv(request),
    OFS_CLAIM_ACTION: "end",
    OFS_TASK_ID: end.taskId,
    OFS_TASK_STATUS: end.status,
    OFS_TASK_REASON: end.reason.slice(0, MAX_REASON_CHARS),
    OFS_TASK_PULL_REQUEST: end.pullRequest,
  };
}

/** Why a command of a source failed, or undefined when it ended with 0. */
export function commandProblem(
  what: string,
  result: CommandResult,
  timeoutMs: number,
): string | undefined {
  if (result.timedOut) return `${what} timed out after ${timeoutMs / 1000}s`;
  if (result.exitCode === null) return `${what} did not run to its end`;
  return result.exitCode === 0
    ? undefined
    : `${what} exited with code ${result.exitCode}`;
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
  after: z
    .object({ by: z.string(), expired: z.string().optional() })
    .optional(),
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
  const problem = commandProblem("the claim command", result, timeoutMs);
  if (problem !== undefined) throw new ClaimError(problem);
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
  if (answer.claimed) {
    const before = oneLine(answer.after?.by);
    if (before === undefined) return { claimed: true };
    const expired = oneLine(answer.after?.expired);
    return {
      claimed: true,
      after: expired === undefined ? { by: before } : { by: before, expired },
    };
  }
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

/** What a poll did for the claims of its own tasks, in a few words; empty for nothing. */
export function claimsText(claims: PollClaims | undefined): string[] {
  if (claims === undefined) return [];
  const parts: string[] = [];
  if (claims.renewed.length > 0)
    parts.push(`renewed the claim of ${claims.renewed.join(", ")}`);
  for (const e of claims.ended)
    parts.push(`told the source ${e.taskId} (${e.key}) ${e.status}`);
  for (const l of claims.lost)
    parts.push(`lost the claim of ${l.key} to ${l.by}: cancelled ${l.taskId}`);
  for (const p of claims.problems)
    parts.push(`claim of ${p.key} not looked after: ${p.reason}`);
  return parts;
}
