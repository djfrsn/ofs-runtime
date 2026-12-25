/**
 * The built-in scorer, `quality`, for a factory without it: `ofs doctor` prints the command that
 * copies its file from this package. The doctor writes nothing; a person runs the command.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { EffectiveFactory } from "../model/types.js";
import type { AddCheck } from "./checks.js";

const SLUG = "quality";

/** The scorer's folder as this package ships it, in the factory a new one is copied from. */
const shipped = (): string =>
  fileURLToPath(
    new URL(`../../examples/sample-factory/scorers/${SLUG}`, import.meta.url),
  );

/** A path as one word of a shell. */
const word = (path: string): string => `'${path.replaceAll("'", `'\\''`)}'`;

/** One line for a factory whose files, in the folder `root`, have no scorer `quality`. */
export function offerQuality(
  root: string,
  name: string,
  { loaded }: EffectiveFactory,
  add: AddCheck,
): void {
  if (loaded.scorers[SLUG] !== undefined) return;
  const scorers = word(join(root, "scorers"));
  add(
    "ok",
    `${name} ${SLUG} scorer`,
    `not there, and nothing needs it; to add it (and commit it, where the factory is in git): mkdir -p ${scorers} && cp -R ${word(shipped())} ${scorers}`,
    "not there, and nothing needs it; ofs doctor prints the command that adds it",
  );
}
