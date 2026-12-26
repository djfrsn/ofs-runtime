/**
 * The groups that a factory's file names (`x-ofs.group` on a stage), as the drawing has them:
 * neighbours on the path with one label, and their detours. A detour belongs to the group of the
 * stage it leaves, unless it has another label. A stage with a label anywhere else is in no group:
 * it keeps its place, and its label is a tag on it.
 */
export interface LabelGroup {
  /** `group:<its first stage>`: a label may name two groups that stand apart. */
  readonly id: string;
  readonly label: string;
  /** Its stages on the path, in order: at least one. */
  readonly path: readonly string[];
  /** Its detours, each after what it is reached from. */
  readonly detours: readonly string[];
}

/** The groups of one scope, in the order the path comes to them. */
export function labelGroupsOf(
  path: readonly string[],
  detours: readonly { readonly stage: string; readonly parent: string }[],
  labelOf: (stage: string) => string | undefined,
): LabelGroup[] {
  const runs: { label: string; path: string[] }[] = [];
  let before: string | undefined;
  for (const stage of path) {
    const label = labelOf(stage);
    if (label !== undefined && label === before) runs.at(-1)?.path.push(stage);
    else if (label !== undefined) runs.push({ label, path: [stage] });
    before = label;
  }
  return runs.flatMap((run) => {
    const held = new Set(run.path);
    for (const { stage, parent } of detours)
      if (held.has(parent) && (labelOf(stage) ?? run.label) === run.label)
        held.add(stage);
    // One stage by itself is next to no other of its label.
    const named = [...held].filter((stage) => labelOf(stage) !== undefined);
    if (named.length < 2) return [];
    return [
      {
        ...run,
        id: `group:${run.path[0]}`,
        detours: [...held].filter((stage) => !run.path.includes(stage)),
      },
    ];
  });
}

/** Every stage a group holds. */
export const membersOf = ({ path, detours }: LabelGroup): string[] => [
  ...path,
  ...detours,
];
