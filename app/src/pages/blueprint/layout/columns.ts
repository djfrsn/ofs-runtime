/**
 * Which column each stage beside the path stands in. A detour stands under the stage it leaves, and
 * the line on which it joins the path again runs down its own column: no other stage may stand
 * in that column before the line is out of it.
 */
import type { ScopeRead } from "./routes.ts";

/** A stage beside the path, with those that are reached from it. */
export interface Aside {
  readonly stage: string;
  /** What it is reached from; nothing for a stage that starts on its own. */
  readonly parent?: string | undefined;
  readonly rejoins?: string | undefined;
  readonly children: readonly Aside[];
  /** How many rows under the first of its group. */
  readonly level: number;
  /** In a window that is wide enough for them. */
  readonly column: number;
  /** Nothing stands at its right in its row, so a line reaches it from there. */
  readonly clear: boolean;
}

/** What stands under one stage of the path, in rows. */
export interface Group {
  /** The place of that stage in the path; -1 for the start. */
  readonly under: number;
  /** They start on their own, under a heading. */
  readonly starts: boolean;
  readonly rows: readonly (readonly Aside[])[];
  /** Each after what it is reached from. */
  readonly inOrder: readonly Aside[];
}

type Tree = Pick<Aside, "stage" | "parent" | "rejoins"> & {
  readonly children: readonly Tree[];
};

const wide = (tree: Tree): number =>
  Math.max(
    1,
    tree.children.reduce((sum, child) => sum + wide(child), 0),
  );

function treesUnder(read: ScopeRead, parent: string): Tree[] {
  return read.detours
    .filter((detour) => detour.parent === parent)
    .map((detour) => ({
      ...detour,
      children: treesUnder(read, detour.stage),
    }));
}

/** Gives a tree its columns from `column` on; a row is not known to be clear yet. */
function columned(tree: Tree, column: number, level: number): Aside {
  let next = column;
  const children = tree.children.map((child) => {
    const made = columned(child, next, level + 1);
    next += wide(child);
    return made;
  });
  return { ...tree, children, level, column, clear: true };
}

const flat = (aside: Aside): Aside[] => [
  aside,
  ...aside.children.flatMap(flat),
];

/** The groups of a scope. `apart` puts those that start on their own beside the path too. */
export function groupsOf(read: ScopeRead, apart: boolean): Group[] {
  /** For each column, the place in the path to which a line runs down in it. */
  const taken: number[] = [];
  const placeOf = (stage: string) =>
    stage === "end" ? read.path.length : read.path.indexOf(stage);
  const group = (under: number, trees: readonly Tree[], starts: boolean) => {
    const here = new Set<number>();
    const placed = trees.map((tree) => {
      const columns = (from: number) =>
        Array.from({ length: wide(tree) }, (_, at) => from + at);
      let from = 0;
      while (
        columns(from).some(
          (column) => here.has(column) || (taken[column] ?? -1) > under,
        )
      )
        from += 1;
      for (const column of columns(from)) here.add(column);
      return columned(tree, from, 0);
    });
    const all = placed.flatMap(flat);
    for (const { rejoins, column } of all)
      if (rejoins !== undefined) taken[column] = placeOf(rejoins);
    const inOrder = all.map((aside) => ({
      ...aside,
      clear: !all.some(
        (other) => other.level === aside.level && other.column > aside.column,
      ),
    }));
    const rows: Aside[][] = [];
    for (const aside of inOrder) (rows[aside.level] ??= []).push(aside);
    return { under, starts, rows, inOrder };
  };
  const groups = ["start", ...read.path].map((stage, at) =>
    group(at - 1, treesUnder(read, stage), false),
  );
  if (apart)
    groups.push(
      group(
        read.path.length - 1,
        read.starts.map((stage) => ({ stage, children: [] })),
        true,
      ),
    );
  return groups.filter((one) => one.inOrder.length > 0);
}
