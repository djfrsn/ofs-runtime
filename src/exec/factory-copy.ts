/**
 * The runtime's own copy of the factory a task runs under, so that the closing work of a task can
 * go on under the files it started with after they changed (docs/execution.md).
 *
 * The copy is the text the factory's digest is taken of, kept as a blob of the factory's store
 * (`keepFactory` in `factory-digest.ts`) and read back here. A blob's name is the SHA-256 of its content, so the digest a task records is
 * the name of its copy: nothing else has to be recorded, every task of the same files shares one
 * copy, and a copy whose content is not what its name says is not used.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { EffectiveFactory } from "../model/types.js";
import type { DigestedFactory } from "./factory-digest.js";
import type { Store } from "./store.js";

/** What is looked at before a copy is used: it holds a blueprint. The digest vouches for the rest. */
const WithBlueprint = z.looseObject({
  blueprint: z.looseObject({ root: z.looseObject({}) }),
});
const FactoryCopy = z.custom<DigestedFactory>(
  (value) => WithBlueprint.safeParse(value).success,
);

/** The text of the copy; undefined when there is none, or when it is not what its name says. */
function copyText(store: Store, digest: string): string | undefined {
  let text: string;
  try {
    text = store.readText({ sha256: digest, size: 0, blob: `blobs/${digest}` });
  } catch {
    return undefined;
  }
  const found = createHash("sha256").update(text).digest("hex");
  return found === digest ? text : undefined;
}

/**
 * The copy with this digest; undefined when the store has none (the task was last run by a
 * version that kept no copies).
 */
export function factoryCopy(
  store: Store,
  digest: string,
): DigestedFactory | undefined {
  const text = copyText(store, digest);
  if (text === undefined) return undefined;
  return FactoryCopy.safeParse(JSON.parse(text)).data;
}

/**
 * The factory with this digest, from its copy; undefined without one. `current` is a build of the
 * same factory, for what a copy does not hold: the folder on this machine and the raw tree, which
 * no closing step reads.
 */
export function keptFactory(
  store: Store,
  digest: string,
  current: EffectiveFactory,
): EffectiveFactory | undefined {
  const copy = factoryCopy(store, digest);
  if (copy?.blueprint === undefined) return undefined;
  return {
    ...current,
    repositories: copy.repositories,
    codeForges: copy.codeForges,
    foreman: copy.foreman,
    workers: copy.workers,
    blueprint: copy.blueprint,
    ext: copy.ext,
  };
}
