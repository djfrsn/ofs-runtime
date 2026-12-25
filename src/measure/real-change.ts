import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { MeasureError } from "./scorers.js";
import type { BenchTask } from "./suite.js";
import type { TrialPatch } from "./trial-change.js";
import { git, gitOk } from "./trial-git.js";
import { partNames } from "./trial-workspace.js";

/**
 * The real change a benchmark task was made from (`x-ofs.origin.change`), read from the checkouts of
 * this machine and written as the patches a trial's change is graded from.
 */

/** The real change in one repository. */
export interface RealPart {
  /** The folder of the repository in a trial's copy, and the name of its patch. */
  name: string;
  key: string;
  checkout: string;
  start: string;
  end: string;
}

export interface RealChange {
  parts: RealPart[];
  /** A path of a repository as seen from the folder the checks run in. */
  seen(part: RealPart, path: string): string;
}

async function checkoutWith(
  key: string,
  commits: readonly string[],
  checkouts: Readonly<Record<string, string>>,
): Promise<string> {
  const checkout = checkouts[key];
  if (checkout === undefined)
    throw new MeasureError(
      `repository ${key} is not mapped to a local checkout`,
    );
  for (const commit of commits)
    if (!(await gitOk(checkout, ["cat-file", "-e", `${commit}^{commit}`])))
      throw new MeasureError(
        `commit ${commit} of ${key} is not in its local checkout (fetch it first)`,
      );
  return checkout;
}

/** The task's real change; throws `MeasureError` when its file names none or this machine lacks it. */
export async function realChange(
  task: Pick<BenchTask, "refs" | "origin">,
  checkouts: Readonly<Record<string, string>>,
): Promise<RealChange> {
  if (task.origin === undefined)
    throw new MeasureError(
      "its file names no real change to check it on (x-ofs.origin.change)",
    );
  const { change } = task.origin;
  const names = partNames(task.refs);
  const parts: RealPart[] = [];
  for (const [i, ref] of task.refs.entries()) {
    const end = change.find((c) => c.key === ref.key)?.commit;
    // A repository the real change left alone.
    if (end === undefined) continue;
    const start = ref.commit;
    const checkout = await checkoutWith(ref.key, [start, end], checkouts);
    const name = names[i]?.name ?? ref.name;
    parts.push({ name, key: ref.key, checkout, start, end });
  }
  if (parts.length === 0)
    throw new MeasureError(
      "x-ofs.origin.change names none of the repositories the task starts from",
    );
  const several = task.refs.length > 1;
  return {
    parts,
    seen: ({ name }, path) => (several ? `${name}/${path}` : path),
  };
}

/** Whatever this machine's git configuration says about how a diff looks. */
export const PLAIN_DIFF = [
  "--no-color",
  "--no-ext-diff",
  "--no-textconv",
  "--no-renames",
  "--src-prefix=a/",
  "--dst-prefix=b/",
];

/** Writes the change as patches into `folder`; `without` takes back what it did to one file. */
export async function writeRealChange(
  { parts }: RealChange,
  folder: string,
  without?: { part: RealPart; path: string },
): Promise<Pick<TrialPatch, "name" | "file">[]> {
  mkdirSync(folder, { recursive: true });
  const patches = [];
  for (const part of parts) {
    const file = join(folder, `${part.name}.patch`);
    const but =
      without?.part === part
        ? ["--", ".", `:(top,exclude,literal)${without.path}`]
        : [];
    await git(part.checkout, [
      "diff",
      "--binary",
      "--full-index",
      ...PLAIN_DIFF,
      `--output=${file}`,
      part.start,
      part.end,
      ...but,
    ]);
    patches.push({ name: part.name, file });
  }
  return patches;
}
