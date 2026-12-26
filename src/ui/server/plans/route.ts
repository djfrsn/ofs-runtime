/**
 *   GET /api/factory/<id>/plans   the plans, with how far each task is, and the order of work: from
 *                                 the factory's queue once that holds any (`src/queue/plans.ts`),
 *                                 else from the files on the branch `plans` of its repository
 *
 * The files stand in until every plan is in the queue, and are kept easy to remove: docs/ui.md, "The
 * plan kept as files", says what is outside this folder.
 */
import type { RegisteredFactory } from "../../../registry/config.js";
import { unlinkedFolder } from "../../../registry/git.js";
import { isTerminalStatus } from "../../../numbers/index.js";
import { plansInQueue } from "../../../queue/plans.js";
import { taskHolds } from "../../../runtime/records.js";
import {
  type Asked,
  type Moment,
  momentOf,
  waitOf,
  withoutRunner,
} from "../api/doing.js";
import type { UiContext } from "../context.js";
import { HttpError, refuseOtherSites } from "../http.js";
import type { Route } from "../routes.js";
import { type Landed, NOTHING_LANDED, readLanded } from "./landed.js";
import {
  gaveAll,
  type PlanFiles,
  readPlans,
  readTips,
  type Tips,
} from "./read.js";
import type { OpenState, PlansResponse } from "./types.js";
import { machinesOf, planViews, queueOf, type TaskHere } from "./view.js";

/** What was read at a commit, kept until another commit is asked for. */
class AtCommit<T> {
  private last: { commit: string; value: Promise<T> } | undefined;

  /** `isWhole`: whether what was read may be kept. */
  get(
    commit: string,
    read: () => Promise<T>,
    isWhole: (value: T) => boolean = () => true,
  ): Promise<T> {
    if (this.last?.commit === commit) return this.last.value;
    const last = { commit, value: read() };
    this.last = last;
    const forget = () => {
      if (this.last === last) this.last = undefined;
    };
    // One that failed, or is not whole, is read again when it is asked for next.
    last.value.then((value) => {
      if (!isWhole(value)) forget();
    }, forget);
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
  if (withoutRunner(asked) || store.pauses.of(task.id) !== undefined)
    return "paused";
  const waits =
    task.status === "waiting_gate" ||
    taskHolds(store, task).length > 0 ||
    waitOf(asked) === "person";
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

export function factoryNamed(ctx: UiContext, id: string): RegisteredFactory {
  const entry = ctx.home.registered().find((one) => one.id === id);
  if (entry === undefined) throw new HttpError(404, "no such factory");
  return entry;
}

/** What landed of a factory's work, and the plans' own commit. */
export async function landedOf(
  ctx: UiContext,
  entry: RegisteredFactory,
): Promise<{ folder?: string; tips: Tips; landed: Landed }> {
  // The checkout may not hold the factory's folder, when its files are read from a branch.
  const folder = unlinkedFolder(entry.path);
  if (folder === undefined) return { tips: {}, landed: NOTHING_LANDED };
  const { tips } = await readTips(folder);
  const tip = tips.landed;
  const landed =
    tip === undefined
      ? NOTHING_LANDED
      : await keptOf(ctx, entry.id).landed.get(tip, () =>
          readLanded(folder, tip),
        );
  return { folder, tips, landed };
}

/** The plans the factory's queue holds, else those of the branch; undefined for none. */
async function filesOf(
  ctx: UiContext,
  entry: RegisteredFactory,
  { folder, tips }: Awaited<ReturnType<typeof landedOf>>,
): Promise<PlanFiles | undefined> {
  const queued = plansInQueue(ctx.home.storeOrNone(entry));
  if (queued !== undefined) return queued;
  const commit = tips.plans;
  if (folder === undefined || commit === undefined) return undefined;
  return keptOf(ctx, entry.id).files.get(
    commit,
    () => readPlans(folder, commit),
    gaveAll,
  );
}

async function plans(ctx: UiContext, id: string): Promise<PlansResponse> {
  const entry = factoryNamed(ctx, id);
  const answer = {
    now: ctx.nowIso(),
    factory: { id: entry.id, name: entry.name },
  };
  const known = await landedOf(ctx, entry);
  const found = await filesOf(ctx, entry, known);
  if (found === undefined) return { ...answer, plans: null, unread: [] };
  const { order } = found;
  const lanes = order !== undefined && "lanes" in order ? order.lanes : [];
  const moment = momentOf(ctx);
  const here = tasksHere(ctx, entry, moment);
  const response: PlansResponse = {
    ...answer,
    plans: planViews(found.plans, {
      landed: known.landed,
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
