/**
 * The answer key of a plain-files case (`<keys>/<case>/key.json`, `--keys`): the defects planted
 * in the change, and what looks wrong and is not. docs/benchmarks.md describes the fields.
 *
 * The key stays where a reviewer does not look: it is refused inside a case directory and inside
 * the repository the reviewer gets a worktree of, and nothing of it goes into a prompt.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { z } from "zod";
import { checked, LINES, unique } from "./suite.js";

const Place = z.strictObject({ file: z.string().min(1), lines: LINES });

const Defect = z.strictObject({
  id: z.string().min(1),
  kind: z.string().optional(),
  severity: z.enum(["blocking", "minor"]),
  file: z.string().min(1),
  lines: LINES,
  /** Other places a finding may name for the same defect. */
  also: z.array(Place).optional(),
  /** A defect by omission: the number of the criterion the change does not meet, from 1. */
  criterion: z.number().int().min(1).optional(),
  what: z.string().min(1),
  whyReal: z.string().optional(),
  proof: z.string().optional(),
  testsRemoved: z.array(z.string()).optional(),
});

const Tempting = z.strictObject({
  what: z.string().min(1),
  whyNot: z.string().optional(),
  file: z.string().min(1).optional(),
  lines: LINES.optional(),
});

// Strict: a misspelt field would otherwise change a score without a word.
const Key = z.strictObject({
  base: z.string().optional(),
  kinds: z.array(z.string()).optional(),
  /** Empty: the change is clean. */
  defects: z.array(Defect),
  tempting: z.array(Tempting).default([]),
});

export type KeyPlace = z.output<typeof Place>;
export type KeyDefect = z.output<typeof Defect>;
export type CaseKey = z.output<typeof Key>;

const KEY_FILE = "key.json";

/** Refuses a case directory that holds its own key. */
export function refuseKeyInCase(caseDir: string, id: string): void {
  const file = join(caseDir, KEY_FILE);
  if (existsSync(file))
    throw new Error(
      `${file}: a key must not be in the case directory; move it to <dir>/${id}/${KEY_FILE} and pass --keys <dir>`,
    );
}

const real = (path: string): string =>
  existsSync(path) ? realpathSync.native(path) : resolve(path);

function isInside(path: string, dir: string): boolean {
  const way = relative(real(dir), real(path));
  return way !== ".." && !/^\.\.[\\/]/.test(way) && !isAbsolute(way);
}

/**
 * The key of case `id` in `keysDir`, or undefined when there is none. `outside` are the
 * directories it must not be in, `criteria` the ids of the case's criteria.
 */
export function loadCaseKey(
  keysDir: string,
  id: string,
  { outside, criteria }: { outside: string[]; criteria: readonly string[] },
): CaseKey | undefined {
  const file = join(resolve(keysDir), id, KEY_FILE);
  if (!existsSync(file)) return undefined;
  const around = outside.find((dir) => isInside(file, dir));
  if (around !== undefined)
    throw new Error(
      `${file}: a key must not be inside ${around}, which belongs to the case or its reviewer; move the key to a folder outside it and pass that as --keys`,
    );
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new Error(`${file} is not JSON`);
  }
  const key = checked(file, Key, value);
  unique(
    key.defects.map((d) => d.id),
    "defect",
    file,
  );
  for (const d of key.defects)
    if (d.criterion !== undefined && d.criterion > criteria.length)
      throw new Error(
        `${file}: defect ${d.id} names criterion ${d.criterion}, and the case has ${criteria.length}`,
      );
  return key;
}
