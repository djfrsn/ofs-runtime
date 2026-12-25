/**
 * The factory at a commit no source setting names, such as one of a task's worktree: what
 * `src/improve/limits.ts` compares before and after a task's change.
 */
import { join } from "node:path";
import { factoryYamlAt, treeOf, writeSnapshot } from "./source-snapshot.js";

/** The factory's folder at one commit of a repository, listed from git and not copied yet. */
export interface FactoryAt {
  /** Each file a copy would hold, from the top of the repository, with the id of its content. */
  files: ReadonlyMap<string, string>;
  /** The same for the symbolic links, which no copy holds: the loader follows none (docs/validation.md). */
  links: ReadonlyMap<string, string>;
  /** Copies the files into `dest`, which must not exist, and returns the factory's folder in it. */
  copyTo: (dest: string) => Promise<string>;
}

const byPath = (files: Awaited<ReturnType<typeof treeOf>>["files"]) =>
  new Map(files.map((f) => [f.path, `${f.mode} ${f.id}`]));

/**
 * The factory whose folder is `prefix` in the repository at `repo`, as `commit` has it. Undefined
 * when the commit has none there.
 */
export async function factoryAt(
  at: { repo: string; prefix: string },
  name: string,
  commit: string,
): Promise<FactoryAt | undefined> {
  const place = { ...at, offline: false };
  if ((await factoryYamlAt(place, commit)) === undefined) return undefined;
  const links: Parameters<typeof byPath>[0] = [];
  const tree = await treeOf(place, name, commit, links);
  return {
    files: byPath(tree.files),
    links: byPath(links),
    copyTo: async (dest) => {
      await writeSnapshot(dest, tree);
      return join(dest, "tree", ...at.prefix.split("/").filter(Boolean));
    },
  };
}
