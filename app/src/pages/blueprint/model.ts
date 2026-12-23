/**
 * From the map of a factory to what is drawn and listed: the boxes, cards and lines of the
 * diagram, the icon of each stage, and the words for how many and where.
 */
import type {
  DiagramCard,
  DiagramLine,
  DiagramNode,
  Hue,
} from "../../kit/diagram.tsx";
import type { IconName } from "../../kit/icon.tsx";
import type { Drawing, DrawnEdge, DrawnNode } from "./layout/geometry.ts";
import { stageId } from "./layout/layout.ts";
import type { BlueprintData, LiveData, StageData } from "./reads.ts";

export interface Look {
  readonly icon: IconName;
  readonly hue: Hue;
}

const NEUTRAL: Look = { icon: "stage", hue: "neutral" };

/** The design's stages by name; a hue tells kinds of stage apart and says nothing by itself. */
const BY_NAME: readonly (readonly [RegExp, Look])[] = [
  [/triage/, { icon: "triage", hue: "triage" }],
  [/review/, { icon: "review", hue: "triage" }],
  [/spec|plan|design/, { icon: "spec", hue: "spec" }],
  [/implement|build|fix/, { icon: "implement", hue: "implement" }],
  [/security/, { icon: "security", hue: "security" }],
];

export function lookOfStage(stage: StageData | undefined): Look {
  if (stage === undefined || stage.kind === "scope") return NEUTRAL;
  if (stage.review !== undefined) return { icon: "review", hue: "triage" };
  const name = stage.name.toLowerCase();
  return BY_NAME.find(([word]) => word.test(name))?.[1] ?? NEUTRAL;
}

export function lookOf(node: DrawnNode, blueprint: BlueprintData): Look {
  switch (node.kind) {
    case "start":
      return { icon: "start", hue: "neutral" };
    case "end":
      return { icon: "end", hue: "neutral" };
    case "gate":
      return { icon: "gate", hue: "neutral" };
    default:
      return lookOfStage(blueprint.stages.find((s) => s.name === node.stage));
  }
}

const WHAT = {
  start: "Start",
  end: "End",
  stage: "Stage",
  gate: "Gate",
  scope: "Scope",
} as const;

export const plural = (count: number, one: string, more = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;

/** How often a stage was entered, short enough for its box. */
export function visitsText(entries: number): string {
  if (entries < 1000) return plural(entries, "visit");
  const thousands = entries / 1000;
  return `${thousands >= 100 ? Math.round(thousands) : thousands.toFixed(1)}k visits`;
}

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
): DiagramCard {
  const scope = blueprint.scopes.find((s) => s.name === node.stage);
  return {
    ...placeOf(node),
    name: node.label,
    what: WHAT.scope,
    note: `· ${plural(scope?.stages.length ?? 0, "nested stage")}`,
    foot: scope === undefined ? "" : `Orchestrated by ${scope.worker}`,
    active,
  };
}

function boxOf(
  node: DrawnNode,
  blueprint: BlueprintData,
  live: LiveData | undefined,
): DiagramNode {
  const counted = node.kind === "stage";
  const stage = node.stage ?? "";
  const at = counted ? markOf(stage, live) : undefined;
  const known = counted && live !== undefined;
  return {
    ...placeOf(node),
    name: node.label,
    what: WHAT[node.kind],
    ...lookOf(node, blueprint),
    counted,
    count: known ? visitsText(live.stages[stage]?.entries ?? 0) : undefined,
    mark: at?.mark,
    markWords: at?.words,
  };
}

const lineOf = (edge: DrawnEdge): DiagramLine => ({
  id: edge.id,
  name:
    edge.kind === "link"
      ? `${edge.source} opens its gate ${edge.target}`
      : arrow(edge),
  points: edge.points,
  fixed: edge.kind === "link",
});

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
  const drawn = drawing.nodes.filter((node) => !node.port);
  const cards = drawn
    .filter((node) => node.kind === "scope")
    .map((node) =>
      cardOf(
        node,
        blueprint,
        node.id === selected || around.has(node.stage ?? ""),
      ),
    );
  // The keyboard goes from box to box as a task does: from the top down, and in a row from the left.
  const nodes = drawn
    .filter((node) => node.kind !== "scope")
    .map((node) => boxOf(node, blueprint, live))
    .toSorted((a, b) => a.y - b.y || a.x - b.x);
  return { cards, nodes, lines: drawing.edges.map(lineOf) };
}

export interface ListedRow {
  readonly id: string;
  readonly name: string;
  readonly look: Look;
  readonly depth: number;
  readonly leads: boolean;
}

/** Everything that is a box, in the order a task meets it: a scope, then what it holds. */
export function listed(
  blueprint: BlueprintData,
  drawing: Drawing,
): ListedRow[] {
  const byId = new Map(drawing.nodes.map((n) => [n.id, n]));
  const rows: ListedRow[] = [];
  const push = (node: DrawnNode | undefined, depth: number) => {
    if (node === undefined || node.port) return;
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
