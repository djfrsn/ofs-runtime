/** Which routes to and from a detour run in a lane beside everything, where they have no line of their own. */
import type { LinkLook } from "./lanes.ts";
import type { Route, ScopeRead } from "./routes.ts";

/**
 * In a narrow window: the detours that stand under the box of a group, since they are not of it
 * and leave a stage in the middle of it.
 */
export function underBoxes({ groups, detours }: ScopeRead): string[] {
  return groups.flatMap((group) => {
    const within = new Set([...group.path.slice(0, -1), ...group.detours]);
    return detours.flatMap(({ stage, parent }) =>
      within.has(parent) && !within.has(stage) ? [stage] : [],
    );
  });
}

/** How a route is drawn in a lane; nothing for one that has a line. `put` stand under boxes. */
export function laneLook(
  { detours }: ScopeRead,
  { role, source, target }: Route,
  narrow: boolean,
  put: ReadonlySet<string>,
): LinkLook | undefined {
  if (role !== "detour") return role === "other" ? "other" : undefined;
  if (detours.some((one) => one.stage === target))
    return put.has(target) ? "detour" : undefined;
  // In a narrow window the way back to the path runs beside it, like the other routes.
  if (narrow) return "other";
  const from = detours.find((one) => one.stage === source);
  return from?.rejoins === target ? undefined : "detour";
}
