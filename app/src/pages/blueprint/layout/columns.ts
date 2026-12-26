/**
 * Which column each stage beside the path stands in. A detour stands under the stage it leaves, and
 * the line on which it joins the path again runs down its own column: no other stage may stand
 * in that column before the line is out of it. The detours that stand in the box of a group have
 * the columns next to the path, and any other beside that box the ones after them.
 */
import type { ScopeRead } from "./routes.ts";

/** A stage beside the path, with those that are reached from it. */
export interface Aside {
  readonly stage: string;
  /** What it is reached from; nothing for a stage that starts on its own. */
  readonly parent?: string | undefined;
  readonly rejoins?: string | undefined;
  readonly children: readonly Aside[];
  /** It stands in the box of a group. */
  readonly inside: boolean;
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

type Tree = Pick<Aside, "stage" | "parent" | "rejoins" | "inside"> & {
  readonly children: readonly Tree[];
};

/** Those a tree leads to that stand where it does: in the box with it, or outside with it. */
const withIt = (tree: Tree) =>
  tree.children.filter((child) => child.inside === tree.inside);

/** What stands outside of the box, of a tree that begins in it; else the tree. */
const outsideOf = (tree: Tree): Tree[] =>
  tree.inside ? tree.children.flatMap(outsideOf) : [tree];

const wide = (tree: Tree): number =>
  Math.max(
    1,
    withIt(tree).reduce((sum, child) => sum + wide(child), 0),
  );

/** How many routes of a tree run in lanes. */
const sideRoutes = (read: ScopeRead, tree: Tree): number =>
  read.routes.filter(
    ({ role, source, target }) =>
      role === "other" && source === tree.stage && target !== source,
  ).length +
  tree.children.reduce((sum, child) => sum + sideRoutes(read, child), 0);

function treesUnder(
  read: ScopeRead,
  parent: string,
  held: ReadonlySet<string>,
): Tree[] {
  const trees = read.detours
    .filter((detour) => detour.parent === parent)
    .map((detour) => ({
      ...detour,
      inside: held.has(detour.stage),
      children: treesUnder(read, detour.stage, held),
    }));
  // What is in the box comes first, for the keyboard and in one column. Then the one with the fewest
  // routes beside the path's and the detours': those leave the last one with nothing in their way.
  return trees.toSorted(
    (a, b) =>
      Number(b.inside) - Number(a.inside) ||
      sideRoutes(read, a) - sideRoutes(read, b),
  );
}

/** The columns that are given, and where a stage may stand in them. */
class Columns {
  private readonly of = new Map<string, number>();
  /** For each column, the place in the path to which a line runs down in it. */
  private readonly taken: number[] = [];
  private readonly path: readonly string[];

  constructor(path: readonly string[]) {
    this.path = path;
  }

  /** Puts a tree under stage number `under`, in the first columns from `least` that are free. */
  place(tree: Tree, under: number, here: Set<number>, least: number): void {
    const columns = (from: number) =>
      Array.from({ length: wide(tree) }, (_, at) => from + at);
    const free = (from: number) =>
      columns(from).every(
        (column) => !here.has(column) && (this.taken[column] ?? -1) <= under,
      );
    let from = least;
    while (!free(from)) from += 1;
    for (const column of columns(from)) here.add(column);
    this.give(tree, from);
  }

  private give(tree: Tree, column: number): void {
    const { stage, rejoins } = tree;
    this.of.set(stage, column);
    if (rejoins !== undefined)
      this.taken[column] =
        rejoins === "end" ? this.path.length : this.path.indexOf(rejoins);
    let next = column;
    for (const child of withIt(tree)) {
      this.give(child, next);
      next += wide(child);
    }
  }

  /** The first column after all of these stages. */
  after(stages: readonly string[]): number {
    return Math.max(0, ...stages.map((one) => (this.of.get(one) ?? -1) + 1));
  }

  /** The tree with its columns; a row is not known to be clear yet. */
  columned(tree: Tree, level: number): Aside {
    return {
      ...tree,
      children: tree.children.map((child) => this.columned(child, level + 1)),
      level,
      column: this.of.get(tree.stage) ?? 0,
      clear: true,
    };
  }
}

const flat = (aside: Aside): Aside[] => [
  aside,
  ...aside.children.flatMap(flat),
];

/** The groups of a scope. `apart` puts those that start on their own beside the path too. */
export function groupsOf(read: ScopeRead, apart: boolean): Group[] {
  const columns = new Columns(read.path);
  const held = new Set(read.groups.flatMap((group) => group.detours));
  const group = (
    { under, trees }: { under: number; trees: readonly Tree[] },
    starts: boolean,
  ) => {
    const all = trees.map((tree) => columns.columned(tree, 0)).flatMap(flat);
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
  const rows = ["start", ...read.path].map((stage, at) => ({
    stage,
    under: at - 1,
    trees: treesUnder(read, stage, held),
    here: new Set<number>(),
  }));
  for (let at = 0; at < rows.length; ) {
    const box = read.groups.find((one) => one.path[0] === rows[at]?.stage);
    const run = rows.slice(at, at + (box?.path.length ?? 1));
    at += run.length;
    for (const { trees, under, here } of run)
      for (const tree of trees)
        if (tree.inside) columns.place(tree, under, here, 0);
    const beside = columns.after(box?.detours ?? []);
    for (const row of run) {
      // Under the last stage the box has ended, unless it holds a detour of that stage.
      const under = row === run.at(-1) && !row.trees.some((one) => one.inside);
      for (const tree of row.trees.flatMap(outsideOf))
        columns.place(tree, row.under, row.here, under ? 0 : beside);
    }
  }
  const groups = rows.map((row) => group(row, false));
  if (apart) {
    const trees = read.starts.map((stage) => ({
      stage,
      inside: false,
      children: [],
    }));
    const under = read.path.length - 1;
    const here = new Set<number>();
    for (const tree of trees) columns.place(tree, under, here, 0);
    groups.push(group({ under, trees }, true));
  }
  return groups.filter((one) => one.inOrder.length > 0);
}

/** The last column in the box of each group: the edge of the box needs room after it. */
export function boxEdges(
  read: ScopeRead,
  groups: readonly Group[],
): Set<number> {
  const columnOf = new Map(
    groups.flatMap(({ inOrder }) =>
      inOrder.map(({ stage, column }) => [stage, column] as const),
    ),
  );
  return new Set(
    read.groups.map(({ detours }) =>
      Math.max(-1, ...detours.map((stage) => columnOf.get(stage) ?? -1)),
    ),
  );
}
