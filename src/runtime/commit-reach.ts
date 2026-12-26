/**
 * Which commits are a commit or older, as git says of a checkout, and whether a task lacks a mark
 * there. For `ofs mark` and `ofs done`, and for who only reads: it writes nothing and reaches
 * nothing that does.
 */
import type { TaskMark } from "../exec/states-types.js";
import { gitStream } from "../registry/git.js";

/** A full or abbreviated commit id, and nothing else: never a branch name or a revision. */
export const COMMIT_ID = /^[0-9a-fA-F]{4,40}$/;

/** What git says of the commits it was asked about: which it has, and which are the one or older. */
export interface CommitReach {
  known: ReadonlySet<string>;
  held: ReadonlySet<string>;
}

async function answersOf(
  dir: string,
  args: readonly string[],
  asked: readonly string[],
): Promise<string[]> {
  if (asked.length === 0) return [];
  const chunks: Buffer[] = [];
  const code = await gitStream(dir, args, {
    input: `${asked.join("\n")}\n`,
    onData: (chunk) => {
      chunks.push(chunk);
      return true;
    },
  });
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed in ${dir}`);
  return Buffer.concat(chunks).toString("utf8").split("\n").filter(Boolean);
}

/** The full id of each of `commits` that the repository has, by the id it was given as. */
export async function knownIn(
  dir: string,
  commits: readonly string[],
): Promise<Map<string, string>> {
  const asked = commits.filter((commit) => COMMIT_ID.test(commit));
  const lines = await answersOf(dir, ["cat-file", "--batch-check"], asked);
  return new Map(
    lines.flatMap((line, i) => {
      const [id = "", type] = line.split(" ");
      const name = asked[i];
      return type === "commit" && name !== undefined ? [[name, id]] : [];
    }),
  );
}

/** Which of `commits`, given as anywhere in a log, are `commit` or older. */
export async function heldBy(
  dir: string,
  commit: string,
  commits: readonly string[],
): Promise<CommitReach> {
  const known = await knownIn(dir, [...new Set(commits)]);
  const newer = new Set(
    await answersOf(
      dir,
      ["rev-list", "--stdin"],
      known.size === 0 ? [] : [...new Set(known.values()), `^${commit}`],
    ),
  );
  const held = [...known].flatMap(([name, id]) => (newer.has(id) ? [] : name));
  return { known: new Set(known.keys()), held: new Set(held) };
}

/** Whether the task gets the mark: not one that has it, nor one a newer commit was found red for. */
export function lacks(
  has: TaskMark | undefined,
  { result, commit }: Pick<TaskMark, "result" | "commit">,
  isHeld: (commit: string) => boolean,
): boolean {
  if (has === undefined) return true;
  if (result === "red") return has.result !== "red" || has.commit !== commit;
  return has.result === "red" && isHeld(has.commit);
}
