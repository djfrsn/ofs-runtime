/**
 * What the task of an approved proposal may not change (docs/improve.md, "What the task may not
 * change"): the rules of `loosen.ts`, asked of the task's committed work before a stage that can
 * change files ends, so before anything of it is delivered. No setting turns them off for a task;
 * a person who wants such a change starts an ordinary one.
 *
 * Both versions of the factory are copied from git to one folder, one after the other, because the
 * rules compare factories read from the same path.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { syncedTarget } from "../deliver/state.js";
import type { OfsEvent } from "../exec/events.js";
import { ownChangeBase } from "../exec/task-base.js";
import type { PreparedWorkspace } from "../exec/workspace.js";
import type { ValidateResult } from "../load/index.js";
import { git } from "../registry/git.js";
import { factoryAt, type FactoryAt } from "../registry/factory-at.js";
import {
  FactorySourceError,
  locateFactory,
} from "../registry/source-snapshot.js";
import {
  checkLoosening,
  checkPaths,
  promptFiles,
  type Refusal,
} from "./loosen.js";

interface Limits {
  entry: { name: string; path: string };
  validate: (root: string) => Promise<ValidateResult>;
}

/** The worktrees of the task that have a base, each with the commit the task started from. */
function worktreesOf(workspace: PreparedWorkspace) {
  if (workspace.git)
    return workspace.baseCommit === null
      ? []
      : [{ dir: workspace.cwd, base: workspace.baseCommit }];
  return (workspace.repos ?? []).map((repo) => ({
    dir: join(workspace.cwd, repo.dir),
    base: repo.baseCommit,
  }));
}

/** The paths that are not the same in both. */
function changedPaths(
  before: FactoryAt["files"],
  after: FactoryAt["files"],
): string[] {
  const all = new Set([...before.keys(), ...after.keys()]);
  return [...all]
    .filter((path) => before.get(path) !== after.get(path))
    .toSorted();
}

/** The factory as one commit has it, read and validated in `folder`, which is emptied again. */
async function readIn(
  folder: string,
  at: FactoryAt,
  validate: Limits["validate"],
): Promise<ValidateResult> {
  const dest = join(folder, "factory");
  try {
    return await validate(await at.copyTo(dest));
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

const invalid = (message: string): Refusal[] => [{ rule: "invalid", message }];

/** Why the change from one version of the factory to the other is refused; none when it is not. */
async function refusalsOf(
  before: FactoryAt,
  after: FactoryAt,
  prefix: string,
  validate: Limits["validate"],
): Promise<Refusal[]> {
  // A link that stays as it was is left alone, wherever it leads: the loader follows none.
  const links = changedPaths(before.links, after.links);
  if (links.length > 0)
    return links.map((path) => ({
      rule: "path",
      message: `adds, changes or removes ${path}, a symbolic link: what it stands for cannot be compared`,
    }));
  const changed = changedPaths(before.files, after.files);
  if (changed.length === 0) return [];
  const own = changed
    .filter((path) => path.startsWith(prefix))
    .map((path) => path.slice(prefix.length));
  const folder = mkdtempSync(join(tmpdir(), "ofs-limits-"));
  try {
    const was = await readIn(folder, before, validate);
    const is = await readIn(folder, after, validate);
    const prompts = new Set(
      was.loaded ? promptFiles(was.loaded.factory.data) : [],
    );
    // A file the changed blueprint names as a prompt may be written only when it is new: pointing
    // a stage at a script a check runs, and then editing it, is no change of a prompt.
    for (const file of is.loaded ? promptFiles(is.loaded.factory.data) : [])
      if (!before.files.has(`${prefix}${file}`)) prompts.add(file);
    const paths = checkPaths(own, prompts, prefix === "");
    if (paths.length > 0) return paths;
    if (is.effective === undefined)
      return invalid(
        `leaves the factory invalid: ${is.diagnostics
          .filter((d) => d.severity === "error")
          .map((d) => d.message)
          .join("; ")}`,
      );
    if (was.effective === undefined)
      return invalid(
        "changes a factory that was not valid before, so its controls cannot be compared",
      );
    return checkLoosening(was.effective, is.effective);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** The refusals of one worktree of the task; none for a repository that does not hold the factory. */
async function inWorktree(
  { entry, validate }: Limits,
  events: readonly OfsEvent[],
  worktree: { dir: string; base: string },
  prefix: string,
): Promise<Refusal[]> {
  const { dir } = worktree;
  const head = (await git(dir, ["rev-parse", "HEAD"])).stdout.trim();
  const base = await ownChangeBase(
    dir,
    worktree.base,
    syncedTarget(events),
    head,
  );
  const at = { repo: dir, prefix };
  const before = await factoryAt(at, entry.name, base);
  if (before === undefined) return [];
  const after = await factoryAt(at, entry.name, head);
  if (after === undefined) return invalid("removes factory.yaml");
  return refusalsOf(before, after, prefix, validate);
}

/**
 * Why the committed change of the task is refused, as its agent is told; undefined for a change it
 * may make, and for a task that came from no proposal.
 */
export async function changeRefused(
  limits: Limits,
  events: readonly OfsEvent[],
  workspace: PreparedWorkspace,
): Promise<string | undefined> {
  const from = events.find((e) => e.type === "task.from_proposal");
  if (from?.type !== "task.from_proposal") return undefined;
  const located = await locateFactory(limits.entry.path);
  if (located === undefined) return undefined;
  const refusals: Refusal[] = [];
  for (const worktree of worktreesOf(workspace)) {
    try {
      refusals.push(
        ...(await inWorktree(limits, events, worktree, located.prefix)),
      );
    } catch (error) {
      if (!(error instanceof FactorySourceError)) throw error;
      refusals.push(
        ...invalid(`cannot be compared with the factory: ${error.message}`),
      );
    }
  }
  if (refusals.length === 0) return undefined;
  return [
    `this task came from proposal ${from.payload.proposal}, and such a task may not change how the factory's work is tested, judged or started, nor loosen a control. The change`,
    ...refusals.map((r) => `- ${r.message}`),
    "Undo that part and finish with the rest. Nothing was delivered. A person who wants it starts an ordinary task for it, so say in your summary what is left out.",
  ].join("\n");
}
