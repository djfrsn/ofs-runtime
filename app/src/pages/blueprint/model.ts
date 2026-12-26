/**
 * From the map of a factory to what is drawn and listed: the cards and lines of the diagram with
 * what is chosen, the lists of stages and of gates, and the words for how many and where.
 */
import type { DiagramLine, DiagramNode } from "../../kit/diagram.tsx";
import { stageName } from "../../kit/stage-words.ts";
import type { DrawnLine, Drawing, DrawnNode } from "./layout/geometry.ts";
import { membersOf } from "./layout/label-groups.ts";
import { countsOf, type Route, type ScopeRead } from "./layout/routes.ts";
import { END, type Look, lookOfGate, lookOfStage, START } from "./looks.ts";
import type { BlueprintData, GateData, LiveData, StageData } from "./reads.ts";

export const plural = (count: number, one: string, more = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;

export const stageId = (stage: string) => `stage:${stage}`;
export const gateId = (stage: string, gate: string) => `gate:${stage}/${gate}`;

export const labelOf = (stage: StageData) =>
  stage.displayName ?? stageName(stage.name);

/** What each scope of the blueprint reads as, by its name (`layout/routes.ts`). */
export type Reads = ReadonlyMap<string, ScopeRead>;

/** What is chosen: a stage, by itself or by one of its gates; the start or the end. */
export type Chosen =
  | {
      readonly kind: "stage";
      readonly id: string;
      readonly stage: StageData;
      readonly gate?: GateData | undefined;
    }
  | { readonly kind: "start" | "end"; readonly id: string };

/**
 * What an address names, when it is there. A route has no panel of its own: an address of one, as
 * the page gave before, chooses the stage it leaves.
 */
export function chosenOf(
  { stages, scopes }: BlueprintData,
  at: string | undefined,
): Chosen | undefined {
  if (at === undefined) return undefined;
  if (at === "start:root" || at === "end:root")
    return { kind: at === "end:root" ? "end" : "start", id: at };
  for (const stage of stages) {
    const id = stageId(stage.name);
    if (at === id) return { kind: "stage", id, stage };
    const gate = stage.gates.find((g) => at === gateId(stage.name, g.name));
    if (gate !== undefined) return { kind: "stage", id, stage, gate };
  }
  const leaves = stages.find((stage) =>
    at.startsWith(`${stage.scope}:${stage.name}:`),
  );
  if (leaves !== undefined)
    return { kind: "stage", id: stageId(leaves.name), stage: leaves };
  return scopes.some((scope) => at.startsWith(`${scope.name}:start:`))
    ? { kind: "start", id: "start:root" }
    : undefined;
}

/** The scopes that hold a stage, from its own outwards, without the blueprint itself. */
function scopesAround({ stages }: BlueprintData, stage: StageData): string[] {
  const holder = stages.find((one) => one.name === stage.scope);
  return holder === undefined
    ? []
    : [holder.name, ...scopesAround({ stages, scopes: [] }, holder)];
}

/**
 * The scopes and the groups that stay closed while `chosen` is chosen: it is drawn, so those
 * around it are open.
 */
export function closedBeside(
  blueprint: BlueprintData,
  reads: Reads,
  folded: ReadonlySet<string>,
  chosen: Chosen | undefined,
): ReadonlySet<string> {
  if (chosen?.kind !== "stage") return folded;
  const scopes = scopesAround(blueprint, chosen.stage);
  const drawn = [chosen.stage.name, ...scopes];
  const groups = [...reads.values()]
    .flatMap((read) => read.groups)
    .filter((group) => membersOf(group).some((name) => drawn.includes(name)));
  const around = new Set([...scopes, ...groups.map((group) => group.id)]);
  return new Set([...folded].filter((id) => !around.has(id)));
}

/** The routes that leave what is chosen. */
const leaving = (reads: Reads, chosen: Chosen | undefined): Route[] =>
  [...reads.values()]
    .flatMap((read) => read.routes)
    .filter((route) =>
      chosen?.kind === "stage"
        ? route.source === chosen.stage.name &&
          route.scope === chosen.stage.scope
        : chosen?.kind === "start" &&
          route.source === "start" &&
          route.scope === "root",
    );

/** How many tasks stand at some stages now: under way, and waiting on a person. */
export function nowAt(stages: ReadonlySet<string>, live: LiveData | undefined) {
  const here = live?.positions.filter((one) => stages.has(one.stage)) ?? [];
  const waiting = here.filter((one) => one.status === "waiting_gate").length;
  return { running: here.length - waiting, waiting };
}

/** A stage with all it holds. */
function within({ stages }: BlueprintData, name: string): Set<string> {
  const all = new Set([name]);
  // The set grows while it is read.
  for (const held of all)
    for (const stage of stages) if (stage.scope === held) all.add(stage.name);
  return all;
}

export interface View {
  readonly live?: LiveData | undefined;
  readonly chosen?: Chosen | undefined;
  /** Every route is drawn, not only the path and the detours. */
  readonly all?: boolean;
  /** The route that is pointed at in the panel. */
  readonly pointed?: string | undefined;
  /** The names of the checkpoints at each stage, by its id (`checkpoints.ts`). */
  readonly checkpoints?: ReadonlyMap<string, readonly string[]>;
}

/** A group: closed, it says what is in it, its scopes and all they hold included. */
function groupOf(
  place: Pick<DiagramNode, "id" | "x" | "y" | "w" | "h" | "name">,
  { open, inset, members = [] }: DrawnNode,
  blueprint: BlueprintData,
  live: LiveData | undefined,
  near: ReadonlySet<string>,
): DiagramNode {
  const group = {
    ...place,
    drawn: "group" as const,
    what: "Group",
    icon: "blueprint" as const,
    inset,
    open,
  };
  if (open) return group;
  const held = new Set(members.flatMap((one) => [...within(blueprint, one)]));
  return {
    ...group,
    near: members.some((one) => near.has(stageId(one))),
    note: plural(members.length, "stage"),
    decides: blueprint.stages.some(
      (stage) =>
        held.has(stage.name) &&
        stage.gates.some((gate) => gate.picksRoute === true),
    ),
    ...nowAt(held, live),
  };
}

function nodeOf(
  node: DrawnNode,
  blueprint: BlueprintData,
  reads: Reads,
  { live, checkpoints }: View,
  near: ReadonlySet<string>,
): DiagramNode {
  const place = {
    id: node.id,
    x: node.x,
    y: node.y,
    w: node.w,
    h: node.h,
    name: node.name,
    near: near.has(node.id),
  };
  if (node.kind === "group") return groupOf(place, node, blueprint, live, near);
  const stage = blueprint.stages.find((one) => one.name === node.stage);
  if (stage === undefined)
    return {
      ...place,
      ...(node.kind === "end" ? END : START),
      drawn: "pill",
      what: node.name.join(" "),
    };
  const scope = stage.kind === "scope";
  const held = blueprint.scopes.find((one) => one.name === stage.name);
  return {
    ...place,
    ...lookOfStage(stage),
    drawn: node.open ? "box" : "card",
    what: scope ? "Scope" : "Stage",
    known: stage.name,
    small: node.small,
    tag: node.tag,
    inset: node.inset,
    marksUnder: node.marksUnder,
    note:
      scope && !node.open
        ? plural(held?.stages.length ?? 0, "stage")
        : undefined,
    decides: stage.gates.some((gate) => gate.picksRoute === true),
    ...countsOf(reads.get(stage.scope), stage.name),
    // What an open scope holds says it itself.
    ...nowAt(
      node.open ? new Set([stage.name]) : within(blueprint, stage.name),
      live,
    ),
    next: node.next,
    checkpoints: checkpoints?.get(node.id),
    open: scope ? node.open : undefined,
  };
}

/** The lines to draw, each as strong as what is chosen and pointed at has it. */
function linesOf(
  lines: readonly DrawnLine[],
  own: ReadonlySet<string>,
  { all = false, pointed, chosen }: View,
): DiagramLine[] {
  const stateOf = (line: DrawnLine): DiagramLine["state"] => {
    if (pointed !== undefined && line.routes.includes(pointed))
      return "pointed";
    if (line.routes.some((route) => own.has(route))) return "strong";
    return chosen === undefined ? undefined : "quiet";
  };
  const rank = { quiet: 0, strong: 1, pointed: 2 } as const;
  return (
    lines
      .map(({ id, points, look, dashed, ...line }) => ({
        id,
        points,
        look: look === "path" ? ("path" as const) : ("side" as const),
        dashed,
        state: stateOf({ id, points, look, dashed, ...line }),
        shown: look !== "other" || all,
      }))
      .filter(
        ({ shown, state }) =>
          shown || state === "strong" || state === "pointed",
      )
      .map(({ shown: _shown, ...line }) => line)
      // Lines share a part of their way: the stronger one is on top there.
      .toSorted((a, b) => rank[a.state ?? "quiet"] - rank[b.state ?? "quiet"])
  );
}

/** What the kit's diagram draws. */
interface Parts {
  readonly nodes: DiagramNode[];
  readonly lines: DiagramLine[];
}

export function diagramOf(
  blueprint: BlueprintData,
  reads: Reads,
  drawing: Drawing,
  view: View = {},
): Parts {
  const routes = leaving(reads, view.chosen);
  const near = new Set(
    routes
      .filter((route) => route.source !== route.target)
      .map((route) =>
        route.target === "end" ? `end:${route.scope}` : stageId(route.target),
      ),
  );
  return {
    nodes: drawing.nodes.map((node) =>
      nodeOf(node, blueprint, reads, view, near),
    ),
    lines: linesOf(drawing.lines, new Set(routes.map((r) => r.id)), view),
  };
}

/** How many tasks entered a stage, short enough for a row. */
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

interface ListedRow {
  readonly id: string;
  readonly name: string;
  /** The identifier of a stage, whose name is another. */
  readonly known: string;
  readonly look: Look;
  readonly depth: number;
  /** It holds stages: choosing it leads into them. */
  readonly leads: boolean;
  /** How many tasks entered it, once that is known. */
  readonly count?: string | undefined;
  readonly mark?: "run" | "warn" | undefined;
}

export interface ListedGroup {
  readonly title: "Path" | "Detours" | "Other starts";
  readonly rows: readonly ListedRow[];
}

/**
 * The stages of a scope as the drawing has them: the path, the detours, the other starts. What a
 * scope holds comes after it and is set in.
 */
export function listed(
  blueprint: BlueprintData,
  reads: Reads,
  live?: LiveData | undefined,
  scope = "root",
): ListedGroup[] {
  const rowsOf = (name: string, depth: number): ListedRow[] => {
    const stage = blueprint.stages.find((one) => one.name === name);
    if (stage === undefined) return [];
    const leads = stage.kind === "scope";
    const tasks = leads || live === undefined ? undefined : tasksAt(live, name);
    const { running, waiting } = nowAt(new Set([name]), live);
    const here = running > 0 ? "run" : undefined;
    const row: ListedRow = {
      id: stageId(name),
      name: labelOf(stage),
      known: name,
      look: lookOfStage(stage),
      depth,
      leads,
      count: tasks === undefined ? undefined : tasksText(tasks),
      mark: waiting > 0 ? "warn" : here,
    };
    return [row, ...(leads ? inScope(name, depth + 1) : [])];
  };
  const groupsIn = (name: string, depth: number): ListedGroup[] => {
    const read = reads.get(name);
    if (read === undefined) return [];
    const group = (title: ListedGroup["title"], names: readonly string[]) =>
      names.length === 0
        ? []
        : [{ title, rows: names.flatMap((one) => rowsOf(one, depth)) }];
    return [
      ...group("Path", read.path),
      ...group(
        "Detours",
        read.detours.map((detour) => detour.stage),
      ),
      ...group("Other starts", read.starts),
    ];
  };
  const inScope = (name: string, depth: number): ListedRow[] =>
    groupsIn(name, depth).flatMap((group) => group.rows);
  return groupsIn(scope, 0);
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
      id: gateId(stage.name, gate.name),
      name: gate.name,
      stage: stage.name,
      scope: stage.scope,
      look: lookOfGate(gate),
      waiting:
        stage.gates.length === 1
          ? nowAt(new Set([stage.name]), live).waiting
          : 0,
    })),
  );
}
