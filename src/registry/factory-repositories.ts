/**
 * The repositories a registered factory declares, read from its source without validating it:
 * `selectFactory` and the checkout mapping use them to choose and to warn.
 */

import { parse } from "yaml";
import { z } from "zod";
import { readFactoryTree } from "../load/loader.js";
import type { RepoRef } from "../model/types.js";
import type { RegisteredFactory } from "./config.js";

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
 * The `repositories` a registered factory declares, read from its source (D-ref-1): the
 * working tree, or `factory.yaml` on its branch as last fetched (nothing is fetched to choose).
 */
export async function factoryRepositories(
  f: RegisteredFactory,
): Promise<RepoRef[]> {
  if (f.source === undefined) return declaredRepositories(f.path);
  const { branchFactoryYaml } = await import("./factory-source.js");
  const text = await branchFactoryYaml(f);
  try {
    return repositoriesIn(text === undefined ? undefined : parse(text));
  } catch {
    return [];
  }
}
