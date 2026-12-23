/**
 * Looking after the claims a runtime holds (docs/execution.md, "Work sources and the claim"), at
 * each poll of the trigger, before it lists:
 *
 * - A task that has **not ended** (queued, running, waiting at a gate or for a retry) is claimed
 *   again, which extends its lease. If the source answers that another runtime holds the item
 *   now, the task is cancelled where it is: it must not go on to a second delivery. Its worktree
 *   and branch stay, and a person decides what becomes of the work.
 * - A task that **ended** is told to the source once per end (`OFS_CLAIM_ACTION=end`), with its
 *   status, its reason and its pull request. It is not claimed again: a failed task's lease runs
 *   out unless the task is retried, which makes it a task that has not ended.
 */
import { taskDelivery } from "../deliver/state.js";
import { POLL_ACTOR } from "../exec/actor.js";
import type { CommandResult } from "../exec/commands.js";
import { cancelTask } from "../exec/interventions.js";
import type { PollClaims } from "../exec/poll-types.js";
import {
  type ClaimedTask,
  type Store,
  TERMINAL_STATUSES,
} from "../exec/store.js";
import {
  claimAnswer,
  claimEnv,
  type ClaimRequest,
  commandProblem,
  endEnv,
} from "./work-source.js";

/** The trigger whose claims are looked after, and how its claim command is run. */
interface Tending {
  automation: string;
  /** Who this runtime claims as. */
  claimant: string;
  leaseSeconds: number;
  timeoutMs: number;
  /** Runs the claim command with these variables, in the folder the poll ran in. */
  run: (env: NodeJS.ProcessEnv) => Promise<CommandResult>;
}

/** Renews the claim of one task, or tells the source of its end. */
async function tendOne(
  store: Store,
  tending: Tending,
  held: ClaimedTask,
  claims: PollClaims,
): Promise<void> {
  const request: ClaimRequest = {
    claimant: tending.claimant,
    item: { key: held.key, ticket: held.ticket },
    branch: held.branch,
    leaseSeconds: tending.leaseSeconds,
  };
  const task = store.getTask(held.taskId);
  if (task === undefined) return;
  if (!TERMINAL_STATUSES.includes(task.status)) {
    const answer = claimAnswer(
      await tending.run(claimEnv(request)),
      tending.timeoutMs,
    );
    if (answer.claimed) {
      claims.renewed.push(held.key);
      return;
    }
    cancelTask(store, held.taskId, {
      by: "runtime",
      channel: "poll",
      actor: POLL_ACTOR,
      reason: `the claim on ${held.key} was lost: ${answer.by} holds the item now. The work so far stays on ${held.branch}; a person decides what becomes of it`,
    });
    claims.lost.push({ key: held.key, taskId: held.taskId, by: answer.by });
    return;
  }
  const seq = store.claimEndOwed(held.taskId);
  if (seq === undefined) return;
  const events = store.events(held.taskId);
  const cancelled = events.findLast((e) => e.type === "task.cancelled");
  const status = task.resolved === undefined ? task.status : "resolved";
  const problem = commandProblem(
    "the claim command",
    await tending.run(
      endEnv(request, {
        taskId: held.taskId,
        status,
        reason: task.failureReason ?? cancelled?.payload.reason ?? "",
        pullRequest: taskDelivery(events)?.url ?? "",
      }),
    ),
    tending.timeoutMs,
  );
  if (problem !== undefined) throw new Error(problem);
  store.noteClaimEnd(held.taskId, seq);
  claims.ended.push({ key: held.key, taskId: held.taskId, status });
}

/**
 * Looks after the claim of every task this runtime started for the automation. Returns what it
 * did, or undefined when no claim needed anything. One claim that cannot be looked after is
 * noted with why and tried again at the next poll; the others are still looked after.
 */
export async function tendClaims(
  store: Store,
  tending: Tending,
): Promise<PollClaims | undefined> {
  const claims: PollClaims = { renewed: [], ended: [], lost: [], problems: [] };
  for (const held of store.claimedTasks(tending.automation)) {
    // A claim made under another word (a store copied from another home) is not this one's.
    if (held.claimant !== tending.claimant) continue;
    try {
      await tendOne(store, tending, held, claims);
    } catch (error) {
      claims.problems.push({
        key: held.key,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return Object.values(claims).some((list) => list.length > 0)
    ? claims
    : undefined;
}
