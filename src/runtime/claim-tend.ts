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
import { workLog } from "../exec/rounds.js";
import {
  type StartedTask,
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

/** The branch the task was created for; empty in a log from before it was recorded. */
function branchOf(store: Store, taskId: string): string {
  const [created] = store.eventsOf(taskId, ["task.created"]);
  return created?.payload.branch ?? "";
}

/** Renews the claim of one task, or tells the source of its end. */
async function tendOne(
  store: Store,
  tending: Tending,
  { id: taskId, ticket, trigger: { key } }: StartedTask,
  claims: PollClaims,
): Promise<void> {
  const task = store.getTask(taskId);
  if (task === undefined) return;
  const ended = TERMINAL_STATUSES.includes(task.status);
  const seq = ended ? store.claimEndOwed(taskId) : undefined;
  if (ended && seq === undefined) return;
  const request: ClaimRequest = {
    claimant: tending.claimant,
    item: { key, ticket },
    branch: branchOf(store, taskId),
    leaseSeconds: tending.leaseSeconds,
  };
  if (seq === undefined) {
    const answer = claimAnswer(
      await tending.run(claimEnv(request)),
      tending.timeoutMs,
    );
    if (answer.claimed) {
      claims.renewed.push(key);
      return;
    }
    cancelTask(store, taskId, {
      by: "runtime",
      channel: "poll",
      actor: POLL_ACTOR,
      reason: `the claim on ${key} was lost: ${answer.by} holds the item now. The work so far stays on ${request.branch}; a person decides what becomes of it`,
    });
    claims.lost.push({ key, taskId, by: answer.by });
    return;
  }
  const events = store.events(taskId);
  const cancelled = events.findLast((e) => e.type === "task.cancelled");
  const status = task.resolved === undefined ? task.status : "resolved";
  const problem = commandProblem(
    "the claim command",
    await tending.run(
      endEnv(request, {
        taskId,
        status,
        reason: task.failureReason ?? cancelled?.payload.reason ?? "",
        pullRequest: taskDelivery(workLog(events))?.url ?? "",
      }),
    ),
    tending.timeoutMs,
  );
  if (problem !== undefined) throw new Error(problem);
  store.noteClaimEnd(taskId, seq);
  claims.ended.push({ key, taskId, status });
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
  for (const held of store.startedBy(tending.automation)) {
    // It claimed nothing, or under another word (a store copied from another home).
    if (held.trigger.claimant !== tending.claimant) continue;
    if (held.ticket === undefined) continue;
    try {
      await tendOne(store, tending, held, claims);
    } catch (error) {
      claims.problems.push({
        key: held.trigger.key,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return Object.values(claims).some((list) => list.length > 0)
    ? claims
    : undefined;
}
