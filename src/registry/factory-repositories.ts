/**
 * The repositories a registered factory declares, read from its source without validating it:
 * `selectFactory` and the checkout mapping use them to choose and to warn. Also the folder a
 * viewer reads a factory's files from (`viewedSourceFolder`).
 */

import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { factorySnapshotPath } from "../exec/home.js";
import { readFactoryTree } from "../load/loader.js";
import type { RepoRef } from "../model/types.js";
import type { RegisteredFactory } from "./config.js";
import type { BranchCommit } from "./factory-source.js";
import { gitSync } from "./git.js";

/**
 * The folder a viewer reads a registered factory's files from, synchronously and without
 * writing (the control room's overview; D-ref-4): the registered folder for the working tree,
 * else the copy of the commit the source branch names as last fetched. Nothing is fetched and
 * nothing is copied: undefined when the branch names no commit or no task or `ofs register`
 * wrote the copy of its commit yet.
 */
export function viewedSourceFolder(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): string | undefined {
  const branch = entry.source?.branch;
  if (branch === undefined) return entry.path;
  // Run from the nearest folder there is: the checkout may not hold the factory's folder.
  let cwd = entry.path;
  while (!existsSync(cwd) && dirname(cwd) !== cwd) cwd = dirname(cwd);
  // A local branch of that name first, as git and the runtime resolve it (D-ref-4).
  const commitOf = (ref: string) =>
    gitSync(cwd, ["rev-parse", "--verify", "--quiet", ref]);
  const commit =
    commitOf(`refs/heads/${branch}`) ?? commitOf(`refs/remotes/${branch}`);
  if (commit === undefined) return undefined;
  const folder = factorySnapshotPath(entry.path, commit, env);
  return existsSync(folder) ? folder : undefined;
}

/** A `repositories` entry as written: owner and name are required; a `codeForge` that is not a string and a `deferred` that is not `true` are ignored. */
const declaredRepoSchema = z.object({
  owner: z.string(),
  name: z.string(),
  codeForge: z.string().optional().catch(undefined),
  deferred: z.literal(true).optional().catch(undefined),
});

/** `codeForges` naming exactly one forge. */
const singleForgeSchema = z.tuple([z.string()]);

/** The two keys of a factory.yaml this module reads, unchecked. */
const factoryDataSchema = z.object({
  repositories: z.unknown().optional(),
  codeForges: z.unknown().optional(),
});

function asRepo(value: unknown): RepoRef | undefined {
  const parsed = declaredRepoSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const { owner, name, codeForge, deferred } = parsed.data;
  const repo: RepoRef = { owner, name };
  if (codeForge !== undefined) repo.codeForge = codeForge;
  if (deferred === true) repo.deferred = true;
  return repo;
}

/** The `repositories` of a parsed factory.yaml, each given the factory's only code forge. */
function repositoriesIn(data: unknown): RepoRef[] {
  const found = factoryDataSchema.safeParse(data);
  if (!found.success) return [];
  const list = found.data.repositories;
  if (!Array.isArray(list)) return [];
  const forges = singleForgeSchema.safeParse(found.data.codeForges);
  const onlyForge = forges.success ? forges.data[0] : undefined;
  return list
    .map(asRepo)
    .filter((r): r is RepoRef => r !== undefined)
    .map((r) =>
      r.codeForge === undefined && onlyForge !== undefined
        ? { ...r, codeForge: onlyForge }
        : r,
    );
}

/** The `repositories` of a factory as written in its factory.yaml (no validation; empty when unreadable). */
function declaredRepositories(root: string): RepoRef[] {
  return repositoriesIn(readFactoryTree(root).loaded?.factory.data);
}

/**
 * The `repositories` a registered factory declares, read from its source (D-ref-1, D-ref-4): the
 * working tree, or `factory.yaml` on its branch. With `fetched` (a task is created on the
 * answer) the branch is fetched first and the commit it was read at is put in `fetched` by
 * factory id, so the task is created on that same commit; else it is read as last fetched.
 */
export async function factoryRepositories(
  f: RegisteredFactory,
  fetched?: Map<string, BranchCommit>,
): Promise<RepoRef[]> {
  if (f.source === undefined) return declaredRepositories(f.path);
  const { branchFactoryYaml } = await import("./factory-source.js");
  const read = await branchFactoryYaml(f, fetched !== undefined);
  if (read === undefined) return [];
  fetched?.set(f.id, read.at);
  try {
    return repositoriesIn(parse(read.text));
  } catch {
    return [];
  }
}
