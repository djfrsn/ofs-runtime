/**
 *   GET /api/factory/<id>/plans   the plans kept as files on the branch `plans` of the factory's
 *                                 repository, with how far each task is
 *
 * It stands in until the runtime plans by itself, and is kept easy to remove: docs/ui.md, "The plan
 * kept as files", says what is outside this folder.
 */
import type { RegisteredFactory } from "../../../registry/config.js";
import { unlinkedFolder } from "../../../registry/git.js";
import type { UiContext } from "../context.js";
import { HttpError, refuseOtherSites } from "../http.js";
import type { Route } from "../routes.js";
import { type Landed, NOTHING_LANDED, readLanded } from "./landed.js";
import { type PlanFiles, readPlans, readTips } from "./read.js";
import type { PlansResponse } from "./types.js";
import { planViews, type TaskHere } from "./view.js";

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

/** The factory's tasks by their ticket, oldest first. */
function tasksHere(
  ctx: UiContext,
  entry: RegisteredFactory,
): Map<string, TaskHere[]> {
  const here = new Map<string, TaskHere[]>();
  // A factory that never ran has a plan all the same.
  const store = ctx.home.storeOrNone(entry);
  if (store === undefined) return here;
  const { pulls } = ctx.index(entry);
  for (const { id, status, ticket } of store.listTasks()) {
    if (ticket === undefined) continue;
    const tasks = here.get(ticket) ?? [];
    const delivered = [...(pulls.get(id)?.pulls ?? [])];
    tasks.push({
      id,
      status,
      pulls: delivered.map(([url, number]) => ({ number, url })),
    });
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
  return {
    ...answer,
    plans: planViews(found.plans, {
      landed: done,
      here: tasksHere(ctx, entry),
    }),
    unread: found.unread,
  };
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
