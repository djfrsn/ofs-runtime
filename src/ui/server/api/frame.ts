/**
 * What the frame of the new control room shows beside the overview:
 *
 *   GET /api/frame             the runtime's version, the person of this machine as their events
 *                              name them, and the tasks that changed last, in every factory
 *   GET /api/frame/factories   of each registered factory: the branch its files are read from,
 *                              and whether this machine can run it, as the Blueprint says it
 *   GET /api/frame/proposals?factory=<id>   how many proposals of the factory await an answer
 *
 * Three routes: the second reads and checks every factory's files, so the page asks for it less
 * often, and the third runs git for a proposal, so it is asked for the factory the reader is in
 * and not at every event.
 */
import { existsSync, readFileSync } from "node:fs";
import { listChanges, listProposals } from "../../../improve/read.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { git } from "../../../registry/git.js";
import { readerName } from "../../../runtime/actor.js";
import { isObject, isString } from "../../../load/json.js";
import type {
  FrameFactoriesResponse,
  FrameFactoryView,
  FrameProposalsResponse,
  FrameResponse,
  RecentTaskView,
} from "../api-types.js";
import { labelsOf } from "../../../deliver/state.js";
import { titleOf, type UiContext } from "../context.js";
import { factoryMap } from "../factory-map.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import { momentOf, waitOf, withoutRunner } from "./doing.js";
import { stepInRow } from "./step-ins.js";

/** How many tasks the frame lists. */
const RECENT = 4;

/** The version in `package.json`, read once: it does not change while the server runs. */
let version: string | undefined;
export function runtimeVersion(): string {
  if (version !== undefined) return version;
  version = "0.0.0";
  try {
    const pkg: unknown = JSON.parse(
      readFileSync(
        new URL("../../../../package.json", import.meta.url),
        "utf8",
      ),
    );
    if (isObject(pkg) && isString(pkg["version"])) version = pkg["version"];
  } catch {
    // A build without its package.json names no version.
  }
  return version;
}

/** The tasks of every readable factory that changed last, newest first. */
function recentTasks(ctx: UiContext): RecentTaskView[] {
  const all = ctx.home.factories().flatMap((entry) =>
    ctx.home
      .store(entry)
      .listTasks()
      .map((task) => ({ entry, task })),
  );
  const moment = momentOf(ctx);
  return all
    .toSorted((a, b) => b.task.updatedAt - a.task.updatedAt)
    .slice(0, RECENT)
    .map(({ entry, task }) => {
      const index = ctx.index(entry);
      const facts = index.task(task.id);
      const view: RecentTaskView = {
        factory: { id: entry.id, name: entry.name },
        id: task.id,
        title: titleOf(task.request),
        status: task.status,
        changedAt: new Date(task.updatedAt).toISOString(),
      };
      Object.assign(view, labelsOf(facts));
      const { finishedByHand } = stepInRow(
        task,
        index.stepIns.get(task.id),
        index.nearMatches.get(task.id),
      );
      if (finishedByHand !== undefined) view.finishedByHand = finishedByHand;
      const store = ctx.home.store(entry);
      if (task.status === "running" && withoutRunner({ store, task, moment }))
        view.paused = true;
      const waits = waitOf({ store, task, index, moment, now: ctx.now() });
      if (waits !== undefined) view.waits = waits;
      return view;
    });
}

function frame(ctx: UiContext): FrameResponse {
  return {
    now: ctx.nowIso(),
    version: runtimeVersion(),
    actor: { name: readerName(ctx.home) },
    recent: recentTasks(ctx),
  };
}

/**
 * The branch a factory's files are read from: the one its `source` names, else the one checked
 * out in its folder. Undefined outside a git repository and on a detached HEAD. It reads only,
 * and takes no optional lock, so the person's index is not written.
 */
async function branchOf(entry: RegisteredFactory): Promise<string | undefined> {
  if (entry.source !== undefined) return entry.source.branch;
  if (!existsSync(entry.path)) return undefined;
  const read = await git(
    entry.path,
    ["symbolic-ref", "--quiet", "--short", "HEAD"],
    60_000,
    { GIT_OPTIONAL_LOCKS: "0" },
  ).catch(() => undefined);
  const branch = read?.code === 0 ? read.stdout.trim() : "";
  return branch === "" ? undefined : branch;
}

async function factoryView(
  ctx: UiContext,
  entry: RegisteredFactory,
): Promise<FrameFactoryView> {
  const [map, branch] = await Promise.all([
    factoryMap(ctx, entry),
    branchOf(entry),
  ]);
  const errors = map.diagnostics.filter(
    ({ severity }) => severity === "error",
  ).length;
  const view: FrameFactoryView = {
    id: entry.id,
    errors,
    canRun: map.readiness.canRun,
  };
  if (branch !== undefined) view.branch = branch;
  return view;
}

async function frameFactories(ctx: UiContext): Promise<FrameFactoriesResponse> {
  return {
    now: ctx.nowIso(),
    factories: await Promise.all(
      ctx.home.registered().map((entry) => factoryView(ctx, entry)),
    ),
  };
}

function frameProposals(ctx: UiContext, url: URL): FrameProposalsResponse {
  const id = url.searchParams.get("factory");
  const entry = ctx.home.registered().find((one) => one.id === id);
  if (entry === undefined) throw new HttpError(404, "no such factory");
  const open = listProposals(entry, ctx.home.env).filter(
    ({ current }) => current === "open",
  );
  const waiting = listChanges(ctx.home, entry).filter(
    ({ state }) => state === "waiting",
  );
  return { now: ctx.nowIso(), open: open.length + waiting.length };
}

export const routes: Route[] = [
  { pattern: /^\/api\/frame$/, handle: ({ ctx }) => frame(ctx) },
  {
    pattern: /^\/api\/frame\/factories$/,
    handle: ({ ctx }) => frameFactories(ctx),
  },
  {
    pattern: /^\/api\/frame\/proposals$/,
    handle: ({ ctx, url }) => frameProposals(ctx, url),
  },
];
