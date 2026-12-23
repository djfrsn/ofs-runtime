/**
 * From the map of a factory to what is drawn and listed: the boxes, cards and lines of the
 * diagram, the icon of each stage, and the words for how many and where.
 */
import type {
  DiagramCard,
  DiagramLine,
  DiagramNode,
} from "../../kit/diagram.tsx";
import type { Drawing, DrawnEdge, DrawnNode } from "./layout/geometry.ts";
import { stageId } from "./layout/layout.ts";
import { type Look, lookOf } from "./looks.ts";
import type { BlueprintData, LiveData } from "./reads.ts";

const WHAT = {
  start: "Start",
  end: "End",
  stage: "Stage",
  gate: "Gate",
  scope: "Scope",
} as const;

export const plural = (count: number, one: string, more = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;

/** The tasks that stand at `stage` now, as a mark and as words. */
export function markOf(stage: string, live: LiveData | undefined) {
  const here = live?.positions.filter((p) => p.stage === stage) ?? [];
  if (here.length === 0) return undefined;
  const waiting = here.filter((p) => p.status === "waiting_gate").length;
  const words =
    waiting > 0
      ? `${plural(here.length, "task")} here, ${waiting} waiting on a person`
      : `${plural(here.length, "task")} here`;
  return { mark: waiting > 0 ? ("warn" as const) : ("run" as const), words };
}

/** The scopes a thing is in, from its own outwards. */
function scopesAround(scope: string, blueprint: BlueprintData): string[] {
  const holder = blueprint.stages.find((s) => s.name === scope);
  return holder === undefined
    ? [scope]
    : [scope, ...scopesAround(holder.scope, blueprint)];
}

const arrow = (edge: DrawnEdge) => `${edge.source} → ${edge.target}`;

/** What a transition is called: where it comes from and where it leads. */
export const transitionName = arrow;

export interface DiagramParts {
  readonly cards: DiagramCard[];
  readonly nodes: DiagramNode[];
  readonly lines: DiagramLine[];
}

const placeOf = ({ id, x, y, w, h }: DrawnNode) => ({ id, x, y, w, h });

function cardOf(
  node: DrawnNode,
  blueprint: BlueprintData,
  active: boolean,
  way: Way | undefined,
): DiagramCard {
  const scope = blueprint.scopes.find((s) => s.name === node.stage);
  return {
    ...placeOf(node),
    name: node.label,
    what: WHAT.scope,
    note: `· ${plural(scope?.stages.length ?? 0, "nested stage")}`,
    foot: scope === undefined ? "" : `Orchestrated by ${scope.worker}`,
    active,
    faded: way !== undefined && !active,
  };
}

/** How many tasks entered a stage, short enough for its box. */
export function tasksText(tasks: number): string {
  if (tasks < 1000) return plural(tasks, "task");
  const thousands = tasks / 1000;
  return `${thousands >= 100 ? Math.round(thousands) : thousands.toFixed(1)}k tasks`;
}

/** A stage the read does not name was entered by no task. */
function tasksAt(live: LiveData, stage: string): number | undefined {
  const counts = live.stages[stage];
  return counts === undefined ? 0 : counts.tasks;
}

/** The second line of the blueprint's own Start: who orchestrates the whole. */
function noteOf(node: DrawnNode, blueprint: BlueprintData): string | undefined {
  if (node.kind !== "start" || node.scope !== "root") return undefined;
  const root = blueprint.scopes.find((s) => s.name === "root");
  return root === undefined ? undefined : `Orchestrated by ${root.worker}`;
}

function boxOf(
  node: DrawnNode,
  blueprint: BlueprintData,
  live: LiveData | undefined,
  way: Way | undefined,
): DiagramNode {
  const counted = node.kind === "stage";
  const terminal = node.kind === "start" || node.kind === "end";
  const stage = node.stage ?? "";
  const at = counted ? markOf(stage, live) : undefined;
  const tasks =
    counted && live !== undefined ? tasksAt(live, stage) : undefined;
  return {
    ...placeOf(node),
    name: node.label,
    what: WHAT[node.kind],
    ...lookOf(node, blueprint),
    shape: node.kind === "gate" ? "pill" : "box",
    note: noteOf(node, blueprint),
    where: terminal && node.scope !== "root" ? `in ${node.scope}` : undefined,
    counted,
    count: tasks === undefined ? undefined : tasksText(tasks),
    mark: at?.mark,
    markWords: at?.words,
    faded: way !== undefined && !way.nodes.has(node.id),
  };
}

const lineOf = (edge: DrawnEdge, way: Way | undefined): DiagramLine => ({
  id: edge.id,
  name:
    edge.kind === "link"
      ? `${edge.source} opens its gate ${edge.target}`
      : arrow(edge),
  points: edge.points,
  fixed: edge.kind === "link",
  lit: way?.lines.has(edge.id) === true,
  faded: way !== undefined && !way.lines.has(edge.id),
});

/** The way of a chosen transition: its line, the gates it passes, and the two boxes it joins. */
interface Way {
  readonly nodes: ReadonlySet<string>;
  readonly lines: ReadonlySet<string>;
}

function wayOf(
  drawing: Drawing,
  selected: string | undefined,
): Way | undefined {
  const chosen = drawing.edges.find(
    (e) => e.id === selected && e.kind === "transition",
  );
  if (chosen === undefined) return undefined;
  const nodes = new Set([chosen.from, chosen.to]);
  const lines = new Set([chosen.id]);
  // Back from the last gate to the stage that opens it: the line passes through each.
  let at = chosen.from;
  for (;;) {
    const link = drawing.edges.find((e) => e.kind === "link" && e.to === at);
    if (link === undefined) break;
    lines.add(link.id);
    nodes.add(link.from);
    at = link.from;
  }
  return { nodes, lines };
}

export function diagramOf(
  blueprint: BlueprintData,
  drawing: Drawing,
  live: LiveData | undefined,
  selected: string | undefined,
): DiagramParts {
  const chosen =
    drawing.nodes.find((n) => n.id === selected) ??
    drawing.edges.find((e) => e.id === selected);
  const around = new Set(scopesAround(chosen?.scope ?? "", blueprint));
  const way = wayOf(drawing, selected);
  const drawn = drawing.nodes;
  const cards = drawn
    .filter((node) => node.kind === "scope")
    .map((node) =>
      cardOf(
        node,
        blueprint,
        node.id === selected || around.has(node.stage ?? ""),
        way,
      ),
    );
  // The keyboard goes from box to box as a task does: from the top down, and in a row from the left.
  const nodes = drawn
    .filter((node) => node.kind !== "scope")
    .map((node) => boxOf(node, blueprint, live, way))
    .toSorted((a, b) => a.y - b.y || a.x - b.x);
  return {
    cards,
    nodes,
    lines: drawing.edges.map((edge) => lineOf(edge, way)),
  };
}

export interface ListedRow {
  readonly id: string;
  readonly name: string;
  readonly look: Look;
  readonly depth: number;
  readonly leads: boolean;
}

/** Everything that is a box, in the order a task meets it: a scope, then what it holds. */
const terminalIn = (node: DrawnNode) =>
  (node.kind === "start" || node.kind === "end") && node.scope !== "root";

export function listed(
  blueprint: BlueprintData,
  drawing: Drawing,
): ListedRow[] {
  const byId = new Map(drawing.nodes.map((n) => [n.id, n]));
  const rows: ListedRow[] = [];
  const push = (node: DrawnNode | undefined, depth: number) => {
    // A scope's own start and end are in the drawing only: the list is of what a factory names.
    if (node === undefined || (depth > 0 && terminalIn(node))) return;
    rows.push({
      id: node.id,
      name:
        node.kind === "start" || node.kind === "end" ? node.kind : node.label,
      look: lookOf(node, blueprint),
      depth,
      leads: node.kind === "scope",
    });
  };
  const walk = (scopeName: string, depth: number) => {
    const scope = blueprint.scopes.find((s) => s.name === scopeName);
    push(byId.get(`start:${scopeName}`), depth);
    for (const name of scope?.stages ?? []) {
      const stage = blueprint.stages.find((s) => s.name === name);
      if (stage === undefined) continue;
      push(byId.get(stageId(name)), depth);
      if (stage.kind === "scope") walk(name, depth + 1);
      for (const gate of stage.gates)
        push(byId.get(`gate:${name}/${gate.name}`), depth);
    }
    push(byId.get(`end:${scopeName}`), depth);
  };
  walk("root", 0);
  return rows;
}

export const transitionsOf = (drawing: Drawing) =>
  drawing.edges.filter((edge) => edge.kind === "transition");
