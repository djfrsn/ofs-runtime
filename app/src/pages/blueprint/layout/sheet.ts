/** What one scope's layout has placed so far: its parts, and the lines between two of them. */
import {
  type DrawnLine,
  type DrawnNode,
  type Point,
  round,
} from "./geometry.ts";
import type { Stand } from "./lanes.ts";
import { atLimit, type Part, type PathEnd, placed } from "./part.ts";
import type { Route, ScopeRead } from "./routes.ts";

export const idsOf = (routes: readonly Route[]) =>
  routes.map((route) => route.id);

/** The lines through the head and the foot of a box that no line from outside goes on in. */
export function ownEnds(
  part: Part,
  entered: boolean,
  left: boolean,
): DrawnLine[] {
  const [node] = part.nodes;
  if (node === undefined) return [];
  const end = (id: string, { routes }: PathEnd, from: number, to: number) =>
    routes.length === 0
      ? []
      : [
          {
            id: `${node.id}:${id}`,
            routes,
            look: "path" as const,
            dashed: false,
            to: `${node.id}:${id}`,
            points: [
              { x: part.rail, y: round(from) },
              { x: part.rail, y: round(to) },
            ],
          },
        ];
  const { y, h } = node;
  return [
    ...(entered ? [] : end("in", part.enter, y, part.enter.y)),
    ...(left ? [] : end("out", part.leave, part.leave.y, y + h)),
  ];
}

/** A part at its place, with the name of what it is. */
export interface Placed {
  readonly name: string;
  readonly part: Part;
}

export class Sheet {
  protected readonly read: ScopeRead;
  protected readonly nodes: DrawnNode[] = [];
  protected readonly lines: DrawnLine[] = [];
  protected readonly headings: Point[] = [];
  protected readonly stands = new Map<string, Stand>();
  /** Under all that is placed. */
  protected bottom = 0;

  constructor(read: ScopeRead) {
    this.read = read;
  }

  /** Puts a part in its place: `x` moves its zero, `y` is where its box begins. */
  protected stand(
    name: string,
    part: Part,
    x: number,
    y: number,
    aside: Pick<Stand, "aside" | "under"> = { aside: false },
  ): Part {
    const made = placed(part, x, y - part.box.y);
    this.nodes.push(...made.nodes);
    this.lines.push(...made.lines);
    this.headings.push(...made.headings);
    this.stands.set(name, { part: made, ...aside });
    this.bottom = Math.max(this.bottom, made.box.y + made.box.h);
    return made;
  }

  /** Whether the path's line goes on under a stage of it, or under the start. */
  protected leadsOn(name: string): boolean {
    const { path, ends } = this.read;
    return name === path.at(-1) || path.length === 0 ? ends : true;
  }

  /** Whether a line beside the path begins at the start, or comes to the end. */
  protected met(name: "start" | "end"): boolean {
    return this.read.routes.some(
      (route) =>
        route.role !== "path" &&
        (name === "start" ? route.source : route.target) === name,
    );
  }

  protected routes(role: Route["role"], source: string, target: string) {
    return this.read.routes.filter(
      (route) =>
        route.role === role &&
        route.source === source &&
        route.target === target,
    );
  }

  protected line(
    look: "path" | "detour",
    [source, target]: readonly [string, string],
    points: readonly Point[],
    inside: readonly string[],
  ): void {
    const routes = this.routes(look, source, target);
    if (routes.length === 0) return;
    this.lines.push({
      id: `${this.read.name}:${source}>${target}`,
      routes: [...idsOf(routes), ...inside],
      look,
      dashed: atLimit(routes),
      to: `${this.read.name}:${target}`,
      points: points.map(({ x, y }) => ({ x: round(x), y: round(y) })),
    });
  }

  /** The line from the foot of a part to the head of one under it; `channel` is where it crosses. */
  protected down(
    look: "path" | "detour",
    from: Placed,
    to: Placed,
    channel?: number,
  ): void {
    const { rail, leave } = from.part;
    const way =
      channel === undefined
        ? []
        : [
            { x: rail, y: channel },
            { x: to.part.rail, y: channel },
          ];
    this.line(
      look,
      [from.name, to.name],
      [
        { x: rail, y: leave.y },
        ...way,
        { x: to.part.rail, y: to.part.enter.y },
      ],
      [...leave.routes, ...to.part.enter.routes],
    );
  }
}
