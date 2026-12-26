/**
 * What a scope reads as while some of its groups are closed: each is then one thing on the path,
 * by the group's id, and the routes to and from its stages are routes to and from it. Routes
 * between two of its stages are left out until it is opened again.
 */
import { membersOf } from "./label-groups.ts";
import type { Detour, Route, ScopeRead } from "./routes.ts";

/** The detours outside the closed groups; one keeps where it joins only when that lies ahead. */
function detoursLeft(
  detours: readonly Detour[],
  path: readonly string[],
  at: (name: string) => string,
): Detour[] {
  const placeOf = new Map(
    ["start", ...path, "end"].map((name, i) => [name, i]),
  );
  const left: Detour[] = [];
  for (const { stage, parent, rejoins } of detours) {
    if (at(stage) !== stage) continue;
    const under = placeOf.get(at(parent)) ?? 0;
    // A detour of a detour stands under the same stage of the path.
    placeOf.set(stage, under);
    const to = rejoins === undefined ? undefined : at(rejoins);
    const ahead = to !== undefined && (placeOf.get(to) ?? 0) > under;
    left.push({ stage, parent: at(parent), rejoins: ahead ? to : undefined });
  }
  return left;
}

export function folded(
  read: ScopeRead,
  closed: ReadonlySet<string>,
): ScopeRead {
  const blocks = read.groups.filter((group) => closed.has(group.id));
  if (blocks.length === 0) return read;
  const blockOf = new Map(
    blocks.flatMap((group) =>
      membersOf(group).map((stage) => [stage, group.id] as const),
    ),
  );
  const at = (name: string) => blockOf.get(name) ?? name;
  const path = [...new Set(read.path.map(at))];
  const steps = new Set(
    read.routes.flatMap(({ role, source, target }) =>
      role === "path" ? [`${at(source)}>${at(target)}`] : [],
    ),
  );
  /** A detour in a group joined the path behind it: that way leaves the group now. */
  const roleOf = (route: Route, source: string, target: string) => {
    const joins = path.includes(target) || target === "end";
    if (route.role !== "detour" || !blockOf.has(route.source) || !joins)
      return route.role;
    return steps.has(`${source}>${target}`) ? "path" : "other";
  };
  return {
    ...read,
    path,
    routes: read.routes.flatMap((route) => {
      const source = at(route.source);
      const target = at(route.target);
      return source === target && blockOf.has(route.source)
        ? []
        : [{ ...route, source, target, role: roleOf(route, source, target) }];
    }),
    detours: detoursLeft(read.detours, path, at),
    groups: read.groups.filter((group) => !closed.has(group.id)),
  };
}
