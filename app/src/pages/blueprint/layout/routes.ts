/**
 * The routes of a blueprint, and what each scope reads as: the normal path, the detours that leave
 * it and join it again, and the stages that start on their own. It is found from the routes
 * alone, by one rule for every blueprint; a file has no field for it.
 */
import { markBackEdges } from "./back.ts";
import { type LabelGroup, labelGroupsOf } from "./label-groups.ts";

interface PlanEdge {
  readonly to: string;
  readonly when?: string | undefined;
  /** It is taken when the condition of no other edge held. */
  readonly fallback?: boolean | undefined;
}

/** How the runtime takes a route that no `to` names. */
type OtherWay = "limit" | "rework" | "replan";

/** What the drawing needs of a stage: the server's map of a blueprint has all of it. */
export interface PlanStage {
  readonly name: string;
  readonly displayName?: string | undefined;
  readonly scope: string;
  readonly kind: "leaf" | "scope";
  /** The name of the group its file puts it in. */
  readonly group?: string | undefined;
  readonly gates: readonly {
    readonly name: string;
    readonly picksRoute?: boolean | undefined;
  }[];
  readonly to: readonly PlanEdge[];
  readonly otherRoutes?:
    | readonly {
        readonly by: OtherWay;
        readonly to: string;
        readonly when: string;
      }[]
    | undefined;
}

export interface Plan {
  readonly scopes: readonly {
    readonly name: string;
    readonly start: readonly PlanEdge[];
    readonly stages: readonly string[];
  }[];
  readonly stages: readonly PlanStage[];
}

export interface Route {
  /** `<scope>:<source>:<place>`, the place among the source's `to` or how the runtime takes it. */
  readonly id: string;
  readonly scope: string;
  /** The stage it leaves, or `start`. */
  readonly source: string;
  /** Where it leads: a stage of the same scope, or `end`. */
  readonly target: string;
  /** An edge the file declares under `to`, or a way of the runtime's own. */
  readonly by: "edge" | OtherWay;
  /** Its condition in words. */
  readonly when?: string | undefined;
  /** It has no condition: it is taken when nothing else is. */
  readonly plain: boolean;
  /** It leads back to a stage the task has passed. */
  readonly back: boolean;
  /** A step of the path, a way into a detour or out of it, or any other. */
  readonly role: "path" | "detour" | "other";
}

export interface Detour {
  readonly stage: string;
  /** What it is reached from: a stage of the path, `start`, or another detour. */
  readonly parent: string;
  /** Where it joins the path again; absent when it only leads back, or on to other detours. */
  readonly rejoins?: string | undefined;
}

export interface ScopeRead {
  readonly name: string;
  readonly routes: readonly Route[];
  readonly path: readonly string[];
  /** The path comes to the end of the scope. */
  readonly ends: boolean;
  readonly detours: readonly Detour[];
  /** No route that leads on from the start comes to these. */
  readonly starts: readonly string[];
  /** The groups its stages' labels make: none without a label. */
  readonly groups: readonly LabelGroup[];
}

const START = "start";
const END = "end";

/** A route while it is read: `from` and `to` are its source and its target. */
type Making = { -readonly [Key in keyof Route]: Route[Key] } & {
  readonly from: string;
  readonly to: string;
};

/** Every route between things of the scope; one that leaves it is reported by validation. */
function routesOf(
  scope: string,
  start: readonly PlanEdge[],
  stages: readonly PlanStage[],
): Making[] {
  const within = new Set([...stages.map((stage) => stage.name), END]);
  const made: Making[] = [];
  const add = (
    source: string,
    place: string | number,
    route: Pick<Route, "target" | "by" | "when" | "plain">,
  ) => {
    if (within.has(route.target))
      made.push({
        id: `${scope}:${source}:${place}`,
        scope,
        source,
        ...route,
        back: false,
        role: "other",
        from: source,
        to: route.target,
      });
  };
  const edges = (source: string, list: readonly PlanEdge[]) =>
    list.forEach(({ to, when = "", fallback }, at) => {
      const words = when.trim();
      add(source, at, {
        target: to,
        by: "edge",
        when: words === "" ? undefined : words,
        plain: fallback === true || words === "",
      });
    });
  edges(START, start);
  for (const { name, to: declared, otherRoutes = [] } of stages) {
    edges(name, declared);
    for (const { by, to, when } of otherRoutes)
      add(name, by, { target: to, by, when, plain: false });
  }
  return made;
}

/** What is reached from `from` by the routes that lead on. */
function reachedFrom(from: string, on: readonly Making[]): Set<string> {
  const seen = new Set([from]);
  // The set grows while it is read.
  for (const at of seen)
    for (const route of on) if (route.from === at) seen.add(route.to);
  return seen;
}

/**
 * Marks the routes that lead back. All but those of a visit limit come first, by the walk from the
 * start; a limit must not change what the others are, so each of its routes leads back when its
 * target comes to its source by routes that lead on.
 */
function markBack(names: readonly string[], routes: readonly Making[]): void {
  const usual = routes.filter((route) => route.by !== "limit");
  markBackEdges([START, ...names, END], usual);
  const forward = usual.filter((route) => !route.back);
  let reached = reachedFrom(START, forward);
  const on = forward.filter((route) => reached.has(route.from));
  let left = routes.filter((route) => !route.back && !on.includes(route));
  const settle = (route: Making) => {
    route.back =
      route.to === route.from || reachedFrom(route.to, on).has(route.from);
    if (!route.back) on.push(route);
  };
  // A limit may lead to a stage nothing else does, whose own routes come next.
  for (;;) {
    const next = left.filter((route) => reached.has(route.from));
    if (next.length === 0) break;
    next.forEach(settle);
    left = left.filter((route) => !next.includes(route));
    reached = reachedFrom(START, on);
  }
  left.forEach(settle);
}

/** How many steps each thing is from the end by routes that lead on. */
function stepsToEnd(on: readonly Making[]): Map<string, number> {
  const steps = new Map([[END, 0]]);
  // The map grows while it is read, the nearest first.
  for (const [at, count] of steps)
    for (const route of on)
      if (route.to === at && !steps.has(route.from))
        steps.set(route.from, count + 1);
  return steps;
}

/**
 * The normal path: from the start, at each stage the route with no condition, and where every one
 * has a condition the one with the fewest steps to the end.
 */
function walkPath(on: readonly Making[]): string[] {
  const steps = stepsToEnd(on.filter((route) => route.by === "edge"));
  const far = (route: Making) => steps.get(route.to) ?? Number.MAX_SAFE_INTEGER;
  const path = [START];
  for (;;) {
    const at = path.at(-1);
    if (at === END) return path;
    const out = on.filter((route) => route.from === at);
    const declared = out.filter((route) => route.by === "edge");
    // A stage that leads on by a way of the runtime's own alone goes on by that.
    const choice = declared.length > 0 ? declared : out;
    const next =
      choice.find((route) => route.plain) ??
      choice.toSorted((a, b) => far(a) - far(b))[0];
    if (next === undefined) return path;
    for (const route of choice) if (route.to === next.to) route.role = "path";
    path.push(next.to);
  }
}

/** Where a detour joins the path again, and which of its routes do that. */
function rejoin(
  { stage, parent }: Detour,
  path: readonly string[],
  on: readonly Making[],
): Detour {
  const joining = on.filter(
    (route) => route.from === stage && path.includes(route.to),
  );
  const first = joining.find((route) => route.by !== "limit") ?? joining[0];
  if (first === undefined) return { stage, parent };
  for (const route of joining)
    if (
      route.to === first.to &&
      (route.by === "limit") === (first.by === "limit")
    )
      route.role = "detour";
  return { stage, parent, rejoins: first.to };
}

/** The detours, each after what it is reached from. */
function detoursOf(walked: readonly string[], on: readonly Making[]): Detour[] {
  const found: Detour[] = [];
  const reached = walked.filter((name) => name !== END);
  // The end is no detour, even where the path stops before it.
  const path = [...reached, END];
  // The list grows while it is read: a detour may lead to another.
  for (const parent of reached)
    for (const { from, to: stage } of on) {
      if (from !== parent || path.includes(stage) || reached.includes(stage))
        continue;
      found.push({ stage, parent });
      reached.push(stage);
      const ways = on.filter(
        (route) => route.from === parent && route.to === stage,
      );
      // Beside a way without one, a visit limit's stays a route of its own: it is dashed.
      const usual = ways.filter((route) => route.by !== "limit");
      for (const route of usual.length > 0 ? usual : ways)
        route.role = "detour";
    }
  // One that leads on to others joins the path where they do.
  return found.map((detour) =>
    found.some((other) => other.parent === detour.stage)
      ? detour
      : rejoin(detour, path, on),
  );
}

function readScope(
  scope: Plan["scopes"][number],
  stages: ReadonlyMap<string, PlanStage>,
): ScopeRead {
  const held = scope.stages.flatMap((name) => stages.get(name) ?? []);
  const names = held.map((stage) => stage.name);
  const routes = routesOf(scope.name, scope.start, held);
  markBack(names, routes);
  const on = routes.filter((route) => !route.back);
  const walked = walkPath(on);
  const detours = detoursOf(walked, on);
  const path = walked.filter((name) => name !== START && name !== END);
  const placed = new Set([...path, ...detours.map((one) => one.stage)]);
  return {
    name: scope.name,
    routes,
    path,
    ends: walked.at(-1) === END,
    detours,
    starts: names.filter((name) => !placed.has(name)),
    groups: labelGroupsOf(path, detours, (name) => stages.get(name)?.group),
  };
}

/** What each scope of a blueprint reads as, by its name. */
export function readBlueprint(plan: Plan): Map<string, ScopeRead> {
  const stages = new Map(plan.stages.map((stage) => [stage.name, stage]));
  return new Map(
    plan.scopes.map((scope) => [scope.name, readScope(scope, stages)]),
  );
}

/** Where a stage that starts on its own goes next: each place once. */
export function nextOf(read: ScopeRead, stage: string): string[] {
  const on = read.routes.filter((r) => r.source === stage && !r.back);
  const usual = on.filter((route) => route.by !== "limit");
  return [...new Set((usual.length > 0 ? usual : on).map((r) => r.target))];
}

/**
 * What a stage's card counts of its routes: how many lead back, and how many skip ahead. A stage
 * that starts on its own names where it goes next, so those routes are not counted again.
 */
export function countsOf(read: ScopeRead | undefined, stage: string) {
  const own = read?.routes.filter((route) => route.source === stage) ?? [];
  const named = read?.starts.includes(stage) ? nextOf(read, stage) : [];
  return {
    back: own.filter((route) => route.back).length,
    ahead: own.filter(
      (route) =>
        !route.back && route.role === "other" && !named.includes(route.target),
    ).length,
  };
}
