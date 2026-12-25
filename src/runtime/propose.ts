/**
 * Starts the task that proposes an improvement for one group of problems (docs/improve.md), for
 * `ofs improve` and for a loop whose stage is the one that proposes. What the task is asked about
 * is written in the transaction that creates it, where it is looked once more for an open proposal
 * on the same group. The task spends the allowance: whoever calls it has a person behind it, one
 * who typed the command or one who switched the loop on.
 */
import { POLL_ACTOR } from "../exec/actor.js";
import type { TaskTrigger } from "../exec/event-payloads.js";
import { newEvent, type PayloadMap } from "../exec/events.js";
import { rootRunId } from "../exec/ids.js";
import type { Who } from "../exec/interventions.js";
import type { Store } from "../exec/store.js";
import {
  changeProposals,
  isAbout,
  isOpenChange,
  usedByChanges,
} from "../improve/change-proposals.js";
import type { Pattern } from "../improve/patterns.js";
import { listProposals } from "../improve/read.js";
import { ImproveError } from "../improve/record-write.js";
import { type ProposalView, usedEventIds } from "../improve/records.js";
import { casesOf, proposalRequest, turnedDown } from "../improve/request.js";
import { problemOf } from "../improve/watch.js";
import type { PollTrigger } from "../load/poll.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { BranchCommit } from "../registry/factory-source.js";
import { locateFactory } from "../registry/source-snapshot.js";
import { startTask, type StartOptions } from "./api.js";
import { refuseTwice } from "./loop-tasks.js";
import type { PollItem } from "./poll-items.js";
import type { TaskSummary } from "./records.js";
import type { Runtime } from "./runtime.js";

export interface ProposalAsk {
  entry: RegisteredFactory;
  /** The problems it is about. */
  group: Pattern;
  who: Who;
  /** The commit a branch factory was read at by whoever starts it. */
  at?: BranchCommit | undefined;
  /** For the loop that starts it: what goes on the task, and its text, which heads the request. */
  loop?: { trigger: TaskTrigger; tell: string };
  /** Called in the transaction that creates the task, before what it is asked about is written. */
  onCreated?: (taskId: string) => void;
}

/** Throws when a proposal on the group, or on one that shares its events, is open: one at a time. */
function refuseSecond(store: Store, group: Pattern): void {
  const open = changeProposals(store).find(
    (p) => isOpenChange(p) && isAbout(p, group),
  );
  if (open !== undefined)
    throw new ImproveError(
      `proposal ${open.id} on ${open.asked.group} is open already${open.asked.group === group.id ? "" : `, and holds problems of ${group.id}`} (ofs improve show ${open.id})`,
    );
}

function askedOf(group: Pattern, who: Who): PayloadMap["improvement.asked"] {
  const asked: PayloadMap["improvement.asked"] = {
    group: group.id,
    problem: problemOf(group),
    cases: casesOf(group),
    evidence: group.eventIds,
    by: who.by,
    channel: who.channel ?? "api",
  };
  if (who.interactive !== undefined) asked.interactive = who.interactive;
  if (who.actor !== undefined) asked.actor = who.actor;
  return asked;
}

/** The events whose problems a proposal has dealt with, whoever asked for it, the older ones included. */
export const proposedFor = (
  runtime: Runtime,
  entry: RegisteredFactory,
): string[] => [
  ...usedByChanges(changeProposals(runtime.store(entry))),
  ...usedEventIds(listProposals(entry, runtime.env)),
];

/** Throws while an older proposal, kept as a record, is open on the group or shares its events. */
function refuseOlder(older: readonly ProposalView[], group: Pattern): void {
  const events = new Set(group.eventIds);
  const open = older.find(
    ({ current, pattern }) =>
      current === "open" &&
      (pattern.id === group.id ||
        pattern.eventIds.some((id) => events.has(id))),
  );
  if (open !== undefined)
    throw new ImproveError(
      `proposal ${open.id} on ${open.pattern.id} is open already (ofs improve show ${open.id})`,
    );
}

/** Queues the task, as `ofs run --detach` queues one; throws while a proposal on the group is open. */
export async function startProposal(
  runtime: Runtime,
  { entry, group, who, at, loop, onCreated }: ProposalAsk,
): Promise<TaskSummary> {
  const store = runtime.store(entry);
  refuseSecond(store, group);
  const older = listProposals(entry, runtime.env);
  refuseOlder(older, group);
  const earlier = turnedDown(group, changeProposals(store), older);
  const prefix = (await locateFactory(entry.path))?.prefix;
  const asked = proposalRequest(group, { earlier, prefix });
  const { trigger, tell = "" } = loop ?? {};
  const request = tell === "" ? asked : `${tell}\n\n${asked}`;
  const start: StartOptions = {
    request,
    item: { title: `Propose: ${problemOf(group)}`, request },
    chosen: { entry, at },
    detach: true,
    purpose: "propose",
    onCreated: (taskId) => {
      onCreated?.(taskId);
      refuseSecond(store, group);
      store.append(
        taskId,
        [newEvent("improvement.asked", askedOf(group, who))],
        { runId: rootRunId(taskId) },
      );
    },
  };
  if (who.actor !== undefined) start.actor = who.actor;
  if (trigger !== undefined) start.trigger = trigger;
  return (await startTask(runtime, start)).task;
}

/** Queues the proposal for one item of a loop that watches the log; throws when it is refused. */
export async function proposeItem(
  runtime: Runtime,
  entry: RegisteredFactory,
  { trigger, at }: { trigger: PollTrigger; at: BranchCommit | undefined },
  { key, pattern, evidence }: PollItem,
): Promise<string> {
  if (pattern === undefined) throw new Error(`${key} names no problems`);
  const started: TaskTrigger = { automation: trigger.automation, key };
  if (trigger.loop !== undefined) started.loop = trigger.loop;
  if (trigger.urgent) started.urgent = true;
  if (evidence !== undefined) started.evidence = evidence;
  const store = runtime.store(entry);
  const task = await startProposal(runtime, {
    entry,
    group: pattern,
    who: { by: "runtime", channel: "poll", actor: POLL_ACTOR },
    at,
    loop: { trigger: started, tell: trigger.text },
    onCreated: (taskId) => refuseTwice(store, trigger, { taskId, evidence }),
  });
  return task.id;
}
