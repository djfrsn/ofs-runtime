/**
 * The repositories a registered factory declares, read from its source without validating it:
 * `selectFactory` and the checkout mapping use them to choose and to warn. The registry loads this
 * module when it reads them, not before (373).
 */

import { parse } from "yaml";
import { z } from "zod";
import type { RepoRef } from "../model/types.js";
import type { RegisteredFactory } from "./config.js";
import type { BranchCommit } from "./factory-source.js";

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
async function declaredRepositories(root: string): Promise<RepoRef[]> {
  // Loaded here: a command that chooses no factory by its repositories reads no factory tree.
  const { readFactoryTree } = await import("../load/loader.js");
  return repositoriesIn(readFactoryTree(root).loaded?.factory.data);
}

/**
 * The `repositories` a registered factory declares, read from its source (414, 417): the
 * working tree, or `factory.yaml` on its branch. With `fetched` (a task is created on the
 * answer) the branch is fetched first and the commit it was read at is put in `fetched` by
 * factory id, so the task is created on that same commit; else it is read as last fetched.
 * Why a branch could not be read is added to `problems`, for the chooser to name.
 */
export async function factoryRepositories(
  f: RegisteredFactory,
  fetched?: Map<string, BranchCommit>,
  problems?: string[],
): Promise<RepoRef[]> {
  if (f.source === undefined) return declaredRepositories(f.path);
  const { branchFactoryYaml } = await import("./factory-source.js");
  const read = await branchFactoryYaml(
    { ...f, source: f.source },
    fetched !== undefined,
  );
  if ("problem" in read) {
    problems?.push(read.problem);
    return [];
  }
  fetched?.set(f.id, read.at);
  try {
    return repositoriesIn(parse(read.text));
  } catch {
    return [];
  }
}
