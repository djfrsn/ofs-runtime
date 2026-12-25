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
import { stageName } from "../../kit/stage-words.ts";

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

const arrow = (edge: DrawnEdge) =>
  `${stageName(edge.source)} → ${stageName(edge.target)}`;

/** What a transition is called: where it comes from and where it leads. */
export const transitionName = arrow;

/** The same by identifiers, as the factory's file has them: the title of the name. */
export const transitionKnown = (edge: DrawnEdge) =>
  `${edge.source} → ${edge.target}`;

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
    known: node.stage,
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
    known: counted ? node.stage : undefined,
    what: WHAT[node.kind],
    ...lookOf(node, blueprint),
    drawn: node.kind === "gate" ? "pill" : "box",
    note: noteOf(node, blueprint),
    where:
      terminal && node.scope !== "root"
        ? `in ${stageName(node.scope)}`
        : undefined,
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
      ? `${stageName(edge.source)} opens its gate ${edge.target}`
      : arrow(edge),
  known:
    edge.kind === "link"
      ? `${edge.source} opens its gate ${edge.target}`
      : transitionKnown(edge),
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

/** `checkpoints` has the names of those at each box or card, by its id (`checkpoints.ts`). */
export function diagramOf(
  blueprint: BlueprintData,
  drawing: Drawing,
  live: LiveData | undefined,
  selected: string | undefined,
  checkpoints?: ReadonlyMap<string, readonly string[]>,
): DiagramParts {
  const chosen =
    drawing.nodes.find((n) => n.id === selected) ??
    drawing.edges.find((e) => e.id === selected);
  const around = new Set(scopesAround(chosen?.scope ?? "", blueprint));
  const way = wayOf(drawing, selected);
  const drawn = drawing.nodes;
  const cards = drawn
    .filter((node) => node.kind === "scope")
    .map((node) => ({
      ...cardOf(
        node,
        blueprint,
        node.id === selected || around.has(node.stage ?? ""),
        way,
      ),
      checkpoints: checkpoints?.get(node.id),
    }));
  // The keyboard goes from box to box as a task does: from the top down, and in a row from the left.
  const nodes = drawn
    .filter((node) => node.kind !== "scope")
    .map((node) => ({
      ...boxOf(node, blueprint, live, way),
      checkpoints: checkpoints?.get(node.id),
    }))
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
  /** The identifier of a stage, whose name is another. */
  readonly known?: string | undefined;
  readonly look: Look;
  readonly depth: number;
  /** It holds stages: choosing it leads into them. */
  readonly leads: boolean;
  /** How many tasks entered it, once that is known; a start and an end have none. */
  readonly count?: string | undefined;
  readonly mark?: "run" | "warn" | undefined;
}

/**
 * The stages in the order a task meets them, what a scope holds after it and set in, with the
 * start and the end of each scope. A gate is not a stage: the gates have a list of their own.
 */
export function listed(
  blueprint: BlueprintData,
  drawing: Drawing,
  live?: LiveData | undefined,
): ListedRow[] {
  const byId = new Map(drawing.nodes.map((n) => [n.id, n]));
  const rows: ListedRow[] = [];
  const push = (node: DrawnNode | undefined, depth: number) => {
    if (node === undefined) return;
    const counted = node.kind === "stage" && live !== undefined;
    const tasks = counted ? tasksAt(live, node.stage ?? "") : undefined;
    rows.push({
      id: node.id,
      name: node.label,
      known: node.stage,
      look: lookOf(node, blueprint),
      depth,
      leads: node.kind === "scope",
      count: tasks === undefined ? undefined : tasksText(tasks),
      mark:
        node.kind === "stage"
          ? markOf(node.stage ?? "", live)?.mark
          : undefined,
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
    }
    push(byId.get(`end:${scopeName}`), depth);
  };
  walk("root", 0);
  return rows;
}

export interface GateRow {
  readonly id: string;
  readonly name: string;
  readonly stage: string;
  readonly scope: string;
  readonly look: Look;
  /** Tasks that wait on a person at its stage, where the stage has this gate alone. */
  readonly waiting: number;
}

/** Every gate of the blueprint, in the order of the stages. */
export function gatesOf(
  blueprint: BlueprintData,
  live: LiveData | undefined,
): GateRow[] {
  return blueprint.stages.flatMap((stage) =>
    stage.gates.map((gate) => ({
      id: `gate:${stage.name}/${gate.name}`,
      name: gate.name,
      stage: stage.name,
      scope: stage.scope,
      look: lookOf(
        {
          kind: "gate",
          stage: stage.name,
          gate: gate.name,
        },
        blueprint,
      ),
      waiting:
        stage.gates.length === 1
          ? (live?.positions.filter(
              (p) => p.stage === stage.name && p.status === "waiting_gate",
            ).length ?? 0)
          : 0,
    })),
  );
}

export const transitionsOf = (drawing: Drawing) =>
  drawing.edges.filter((edge) => edge.kind === "transition");
