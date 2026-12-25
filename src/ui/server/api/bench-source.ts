/**
 *   GET /api/bench-source?factory=<id>   the commit a benchmark run of the factory is read from now,
 *                                        and the branches a person can name in its place
 *
 * For the form that plans a run. It only looks: a branch is read as it was last fetched, and the
 * runtime fetches the one that is named when the run is queued. `src/runtime/bench-queue.ts` decides
 * what can be used; what is said here of a folder with changes is what it refuses.
 */
import type { RegisteredFactory } from "../../../registry/config.js";
import { git } from "../../../registry/git.js";
import { worktreeRecord } from "../../../registry/worktree-state.js";
import type { UiContext } from "../context.js";
import { HttpError, refuseOtherSites } from "../http.js";
import type { Route } from "../routes.js";
import type { BenchSourceResponse } from "./bench-source-types.js";
import { setIf } from "./lenient-fields.js";

/** The most branches that are listed. */
const MOST = 200;
const TIMEOUT_MS = 15_000;

type Branch = BenchSourceResponse["branches"][number];

/** Every branch but an alias of another; a local one hides the fetched one of its name, as in git. */
async function branchesOf(path: string): Promise<Branch[]> {
  const list = await git(
    path,
    [
      "for-each-ref",
      "--sort=-committerdate",
      "--format=%(objectname) %(refname) %(symref)",
      "refs/heads",
      "refs/remotes",
    ],
    TIMEOUT_MS,
  ).catch(() => undefined);
  if (list?.code !== 0) return [];
  const branches = new Map<string, Branch>();
  for (const line of list.stdout.split("\n")) {
    const [commit = "", ref = "", alias = ""] = line.split(" ");
    const [, kind, name] = /^refs\/(heads|remotes)\/(.+)$/.exec(ref) ?? [];
    if (name === undefined || alias !== "") continue;
    if (kind === "heads" || !branches.has(name))
      branches.set(name, { name, commit });
  }
  return [...branches.values()];
}

async function presentOf(
  entry: RegisteredFactory,
  branches: readonly Branch[],
): Promise<BenchSourceResponse["present"]> {
  if (entry.source !== undefined) {
    const { branch } = entry.source;
    const commit = branches.find(({ name }) => name === branch)?.commit;
    return commit === undefined
      ? { branch, problem: `the repository has no branch ${branch}` }
      : { branch, commit };
  }
  const { commit, checkedOut, dirty } = await worktreeRecord(entry.path);
  const present: BenchSourceResponse["present"] = {};
  setIf(present, "branch", checkedOut);
  setIf(present, "commit", commit);
  if (commit === undefined)
    present.problem = "its folder is in no git repository with a commit";
  else if (dirty === true)
    present.problem = "its folder has changes that are in no commit";
  return present;
}

async function benchSource(
  ctx: UiContext,
  id: string | null,
): Promise<BenchSourceResponse> {
  const entry = ctx.home.registered().find((one) => one.id === id);
  if (entry === undefined) throw new HttpError(404, "no such factory");
  const branches = await branchesOf(entry.path);
  return {
    factory: entry.id,
    present: await presentOf(entry, branches),
    branches: branches.slice(0, MOST),
    more: Math.max(0, branches.length - MOST),
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/bench-source$/,
    handle: ({ ctx, url, res }) => {
      // It starts git, so no page of another site may have a browser ask for it.
      refuseOtherSites(res.req);
      return benchSource(ctx, url.searchParams.get("factory"));
    },
  },
];
