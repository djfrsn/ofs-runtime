/**
 *   GET /api/factory/<id>/plans   the plans kept as files on the branch `plans` of the factory's
 *                                 repository, with how far each task is, and the order of work
 *
 * It stands in until the runtime plans by itself, and is kept easy to remove: docs/ui.md, "The plan
 * kept as files", says what is outside this folder.
 */
import type { RegisteredFactory } from "../../../registry/config.js";
import { unlinkedFolder } from "../../../registry/git.js";
import { isTerminalStatus } from "../../../numbers/index.js";
import { taskHolds } from "../../../runtime/records.js";
import {
  type Asked,
  doingOf,
  type Moment,
  momentOf,
  withoutRunner,
} from "../api/doing.js";
import type { UiContext } from "../context.js";
import { HttpError, refuseOtherSites } from "../http.js";
import type { Route } from "../routes.js";
import { type Landed, NOTHING_LANDED, readLanded } from "./landed.js";
import { type PlanFiles, readPlans, readTips } from "./read.js";
import type { OpenState, PlansResponse } from "./types.js";
import { machinesOf, planViews, queueOf, type TaskHere } from "./view.js";

/** What was read at a commit, kept until another commit is asked for. */
class AtCommit<T> {
  private last: { commit: string; value: Promise<T> } | undefined;

  get(commit: string, read: () => Promise<T>): Promise<T> {
    if (this.last?.commit === commit) return this.last.value;
    const last = { commit, value: read() };
    this.last = last;
    // One that failed is read again when it is asked for next.
    last.value.catch(() => {
      if (this.last === last) this.last = undefined;
    });
    return last.value;
  }
}

interface Kept {
  files: AtCommit<PlanFiles>;
  landed: AtCommit<Landed>;
}

/** Of each server, by the id of the factory. */
const kept = new WeakMap<UiContext, Map<string, Kept>>();

function keptOf(ctx: UiContext, factoryId: string): Kept {
  const all = kept.get(ctx) ?? new Map<string, Kept>();
  kept.set(ctx, all);
  const found = all.get(factoryId) ?? {
    files: new AtCommit<PlanFiles>(),
    landed: new AtCommit<Landed>(),
  };
  all.set(factoryId, found);
  return found;
}

/** How a task that has not ended stands, as its row and its card on the Tasks page say it. */
function standingOf(asked: Asked): OpenState {
  const { store, task } = asked;
  if (withoutRunner(asked)) return "paused";
  const waits =
    task.status === "waiting_gate" ||
    taskHolds(store, task).length > 0 ||
    (task.status === "waiting_retry" && doingOf(asked)?.kind === "merge");
  return waits ? "person" : "running";
}

/** The factory's tasks by their ticket, oldest first. */
function tasksHere(
  ctx: UiContext,
  entry: RegisteredFactory,
  moment: Moment,
): Map<string, TaskHere[]> {
  const here = new Map<string, TaskHere[]>();
  // A factory that never ran has a plan all the same.
  const store = ctx.home.storeOrNone(entry);
  if (store === undefined) return here;
  const index = ctx.index(entry);
  const now = ctx.now();
  for (const task of store.listTasks()) {
    const { id, status, ticket } = task;
    if (ticket === undefined) continue;
    const tasks = here.get(ticket) ?? [];
    const delivered = [...(index.pulls.get(id)?.pulls ?? [])];
    const one: TaskHere = {
      id,
      status,
      pulls: delivered.map(([url, number]) => ({ number, url })),
    };
    if (!isTerminalStatus(status))
      one.open = standingOf({ store, task, index, moment, now });
    tasks.push(one);
    here.set(ticket, tasks);
  }
  return here;
}

async function plans(ctx: UiContext, id: string): Promise<PlansResponse> {
  const entry = ctx.home.registered().find((one) => one.id === id);
  if (entry === undefined) throw new HttpError(404, "no such factory");
  const answer = {
    now: ctx.nowIso(),
    factory: { id: entry.id, name: entry.name },
  };
  // The checkout may not hold the factory's folder, when its files are read from a branch.
  const folder = unlinkedFolder(entry.path);
  const { tips } = folder === undefined ? {} : await readTips(folder);
  if (folder === undefined || tips === undefined)
    return { ...answer, plans: null, unread: [] };
  const { files, landed } = keptOf(ctx, entry.id);
  const tip = tips.landed;
  const [found, done] = await Promise.all([
    files.get(tips.plans, () => readPlans(folder, tips.plans)),
    tip === undefined
      ? NOTHING_LANDED
      : landed.get(tip, () => readLanded(folder, tip)),
  ]);
  const { order } = found;
  const lanes = order !== undefined && "lanes" in order ? order.lanes : [];
  const moment = momentOf(ctx);
  const here = tasksHere(ctx, entry, moment);
  const response: PlansResponse = {
    ...answer,
    plans: planViews(found.plans, {
      landed: done,
      here,
      on: machinesOf(lanes),
    }),
    unread: found.unread,
  };
  if (order !== undefined && "problem" in order)
    response.queueUnread = order.problem;
  if (lanes.length > 0) {
    response.queue = { lanes: queueOf(lanes, response.plans ?? []) };
    if (!moment.runner()) response.queue.runnerStopped = true;
  }
  return response;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/plans$/,
    handle: ({ ctx, params, res }) => {
      // It starts git, so no page of another site may have a browser ask for it.
      refuseOtherSites(res.req);
      return plans(ctx, params["id"] ?? "");
    },
  },
];
