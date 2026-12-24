/**
 * Whether a delivery has anything to deliver (docs/delivery.md, "Nothing to deliver"): when the
 * pull request's base holds every commit of the task's branch, no pull request can be opened, and
 * asking again does not change that.
 *
 * What the base holds is taken from what the delivery has: what the stage's sync found when it
 * compared the two, which is in the log, else the remote-tracking branch of the checkout. An agent
 * can move that one, so where it says that work of the task is on the base, the base is fetched
 * and looked at.
 * What git cannot say counts as something to deliver.
 */
import type { NewEvent, OfsEvent } from "../exec/events.js";
import { mayHaveLanded } from "../exec/intervention-landing.js";
import { mergeNoticed } from "../exec/intervention-noticed.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import { readRef } from "../registry/git-files.js";
import { fetchHeads } from "./pushed.js";
import { taskDelivery } from "./state.js";
import { safeGitIn } from "./sync-git.js";
import type { DeliveryTarget, RunTool } from "./target.js";
import type { DeliverNothingPayload } from "./types.js";

/** What the look reads: the task's log, the factory's landing stages, git, and where it stands. */
export interface NothingAsk {
  events: readonly OfsEvent[];
  landing: ReadonlySet<string>;
  visit: number;
  attempt: number;
}

/** That there is nothing to deliver, and a merge by somebody else that this shows. */
export interface Nothing {
  nothing: DeliverNothingPayload;
  noticed: NewEvent[];
}

/**
 * `commit`, and below it what it was before each merge of the base a sync put on it. The last one
 * is the task's own: such a merge is a commit the base does not hold, and carries nothing of the
 * task's.
 */
function beforeSyncs(
  events: readonly OfsEvent[],
  commit: string,
): [own: string, all: string[]] {
  let own = commit;
  const all = [own];
  for (const event of events.toReversed())
    if (event.type === "deliver.synced" && event.payload.merged === own) {
      own = event.payload.head;
      all.push(own);
    }
  return [own, all];
}

/**
 * The head of `base` as the last sync with it fetched it, and the one that held the task's branch
 * at one of its `heads`.
 */
function syncedWith(
  events: readonly OfsEvent[],
  base: string,
  heads: readonly string[],
) {
  const syncs = events.flatMap((e) =>
    e.type === "deliver.synced" && e.payload.base === base ? [e.payload] : [],
  );
  return {
    synced: syncs.findLast((p) => p.target !== undefined)?.target,
    held: syncs.findLast((p) => p.held && heads.includes(p.head))?.target,
  };
}

/**
 * The commit of the base that holds the task's branch, which is at `head`; undefined when none
 * does. A sync has compared the two already and the log has its answer, so git is asked only when
 * the base moved since that answer, or when no sync read the base.
 */
async function holding(
  head: string,
  events: readonly OfsEvent[],
  target: DeliveryTarget,
  tools: { git: string; run: RunTool },
): Promise<string | undefined> {
  const { dir, remote, base } = target;
  const { git, run } = tools;
  const [own, all] = beforeSyncs(events, head);
  const holds = async (commit: string) => {
    const args = ["-C", dir, "merge-base", "--is-ancestor", own, commit];
    return (await run(git, args, dir)).code === 0;
  };
  const { synced, held } = syncedWith(events, base, all);
  if (synced !== undefined) {
    if (held === undefined) return undefined;
    return held === synced || (await holds(synced)) ? synced : undefined;
  }
  const tracked = readRef(dir, `refs/remotes/${remote}/${base}`)?.id;
  if (tracked === undefined || !(await holds(tracked))) return undefined;
  // At the commit the branch was cut from the task made nothing, whoever moved a ref since.
  if (workspaceRecord(events)?.repos[0]?.baseCommit === own) return tracked;
  const fetched = await fetchedBase(target, tools);
  return fetched !== undefined && (await holds(fetched)) ? fetched : undefined;
}

/** The head of the base on the remote now; undefined when it could not be fetched. */
async function fetchedBase(
  { dir, remote, base }: DeliveryTarget,
  { git, run }: { git: string; run: RunTool },
): Promise<string | undefined> {
  const safe = await safeGitIn({ gitPath: git, run }, dir);
  if ("refused" in safe) return undefined;
  const at = { remote, base, branch: undefined };
  const heads = await fetchHeads(safe.git, dir, at);
  return heads === "no-branch" || heads === "no-commit" || "code" in heads
    ? undefined
    : heads.target;
}

/**
 * Looks whether the base of `target` holds everything the task's branch does; undefined when there
 * is something to deliver. When it holds what the task's own pull request was opened with, and no
 * landing of the task can have put it there, somebody merged it, and that is noted.
 */
export async function nothingToDeliver(
  ask: NothingAsk,
  target: DeliveryTarget,
  tools: { git: string; run: RunTool },
): Promise<Nothing | undefined> {
  const { events } = ask;
  const head = readRef(target.dir, `refs/heads/${target.branch}`)?.id;
  if (head === undefined) return undefined;
  const commit = await holding(head, events, target, tools);
  if (commit === undefined) return undefined;
  const published = taskDelivery(events)?.commit;
  const merged =
    published !== undefined &&
    beforeSyncs(events, published)[0] === beforeSyncs(events, head)[0] &&
    !mayHaveLanded(events, ask.landing);
  return {
    nothing: {
      visit: ask.visit,
      attempt: ask.attempt,
      branch: target.branch,
      head,
      base: target.base,
      commit,
    },
    noticed: merged ? [mergeNoticed("delivery", { commit })] : [],
  };
}
