/**
 * What must hold of every drawing, as a list of what does not: the tests of the layout ask it of
 * made-up blueprints, and of this repository's own factory and its examples.
 */
import {
  type Box,
  contains,
  type DrawnLine,
  type Drawing,
  type DrawnNode,
  overlaps,
  type Point,
} from "./geometry.ts";
import { folded } from "./fold.ts";
import { type Plan, readBlueprint, type Route } from "./routes.ts";

/** The least a line runs before its arrow: the arrow's own length. */
const ARROW = 8;

/** A box less a hair at each side, so that a line along its edge does not count as inside it. */
const inside = (box: Box): Box => ({
  x: box.x + 0.5,
  y: box.y + 0.5,
  w: box.w - 1,
  h: box.h - 1,
});

const between = (a: Point, b: Point): Box => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
});

/** A line has no area, and still crosses a box it runs through. */
const crosses = (line: Box, box: Box): boolean =>
  line.x <= box.x + box.w &&
  box.x <= line.x + line.w &&
  line.y <= box.y + box.h &&
  box.y <= line.y + line.h;

interface Segment {
  readonly line: DrawnLine;
  readonly box: Box;
}

const segmentsOf = (line: DrawnLine): Segment[] =>
  line.points
    .slice(1)
    .map((b, at) => ({ line, box: between(line.points[at] ?? b, b) }));

/** Whether `b` stands in the box of the group `a`. */
const holds = (a: DrawnNode, b: DrawnNode) =>
  a.open && b.stage !== undefined && a.members?.includes(b.stage) === true;

function nodeProblems({ nodes, width, height }: Drawing): string[] {
  const problems: string[] = [];
  const whole = { x: 0, y: 0, w: width, h: height };
  const byId = new Map(nodes.map((node) => [node.id, node]));
  if (byId.size !== nodes.length) problems.push("a node is drawn twice");
  for (const node of nodes) {
    if (!contains(whole, node)) problems.push(`${node.id} is off the drawing`);
    const holder = byId.get(`stage:${node.scope}`);
    if (node.scope !== "root" && !(holder && contains(holder, node)))
      problems.push(`${node.id} is not inside ${node.scope}`);
  }
  nodes.forEach((a, at) => {
    for (const b of nodes.slice(at + 1)) {
      if (holds(a, b)) {
        if (!contains(a, b)) problems.push(`${b.id} is not inside ${a.id}`);
      } else if (a.scope === b.scope && overlaps(a, b))
        problems.push(`${a.id} and ${b.id} overlap`);
    }
  });
  return problems;
}

/** How wide a letter of a label is taken to be. */
const LETTER = 6.9;

/** The boxes no line may run through: every card, every label over one, and the other words. */
const solid = ({ nodes, headings }: Drawing) => [
  ...nodes.filter((node) => !node.open),
  ...nodes.flatMap(({ id, x, y, tag }) =>
    tag === undefined
      ? []
      : [
          {
            id: `the label of ${id}`,
            x: x + tag.x,
            y: y - tag.h,
            w: LETTER * Math.max(...tag.lines.map((line) => line.length)),
            h: tag.h,
          },
        ],
  ),
  ...headings.map(({ x, y }) => ({ id: "a heading", x, y, w: 80, h: 16 })),
];

function lineProblems(drawing: Drawing): string[] {
  const problems: string[] = [];
  const cards = solid(drawing);
  const whole = { x: 0, y: 0, w: drawing.width, h: drawing.height };
  for (const line of drawing.lines) {
    const segments = segmentsOf(line);
    const last = segments.at(-1)?.box;
    if (last === undefined || last.w + last.h < ARROW)
      problems.push(`${line.id} has no room for its arrow`);
    for (const { box } of segments) {
      if (box.w > 0 && box.h > 0) problems.push(`${line.id} runs askew`);
      if (!contains(whole, box)) problems.push(`${line.id} is off the drawing`);
      for (const card of cards)
        if (crosses(box, inside(card)))
          problems.push(`${line.id} crosses ${card.id}`);
    }
  }
  return problems;
}

/** Whether two stretches have more than a corner's width in common. */
const both = (from: number, to: number, x: number, y: number) =>
  Math.min(from, x) - Math.max(to, y) > 2;

/** Two lines on top of each other, for more than the width of a corner. */
function onTop(a: Box, b: Box): boolean {
  if (a.w === 0 && b.w === 0)
    return a.x === b.x && both(a.y + a.h, a.y, b.y + b.h, b.y);
  return (
    a.h === 0 &&
    b.h === 0 &&
    a.y === b.y &&
    both(a.x + a.w, a.x, b.x + b.w, b.x)
  );
}

/** Lines run on top of each other only where they leave one stage, or lead to one. */
function sharedProblems(
  { lines }: Drawing,
  routes: readonly Route[],
): string[] {
  const ends = new Map(
    lines.map((line) => {
      const own = routes.filter((route) => line.routes.includes(route.id));
      return [
        line,
        new Set(
          own.flatMap(({ scope, source, target }) => [
            `${scope}:${source}>`,
            `>${scope}:${target}`,
          ]),
        ),
      ];
    }),
  );
  const together = (a: DrawnLine, b: DrawnLine) =>
    a === b || [...(ends.get(a) ?? [])].some((end) => ends.get(b)?.has(end));
  const all = lines.flatMap(segmentsOf);
  return all.flatMap((a, at) =>
    all
      .slice(at + 1)
      .filter((b) => onTop(a.box, b.box) && !together(a.line, b.line))
      .map((b) => `${a.line.id} runs on top of ${b.line.id}`),
  );
}

/** Every route a task can take that is not inside a closed scope has a line. */
function routeProblems(
  { lines, nodes }: Drawing,
  routes: readonly Route[],
): string[] {
  const drawn = new Set(lines.flatMap((line) => line.routes));
  const open = new Set([
    "root",
    ...nodes.flatMap((n: DrawnNode) => (n.open ? [n.stage] : [])),
  ]);
  return routes
    .filter((route) => open.has(route.scope) && !drawn.has(route.id))
    .map((route) => `${route.id} is not drawn`);
}

/** What is wrong with `drawing` as the drawing of `plan`; nothing when it is right. */
export function problemsOf(drawing: Drawing, plan: Plan): string[] {
  // A closed group stands for its stages.
  const closed = new Set(
    drawing.nodes.flatMap(({ kind, open, id }) =>
      kind === "group" && !open ? [id] : [],
    ),
  );
  const routes = [...readBlueprint(plan).values()].flatMap(
    (scope) => folded(scope, closed).routes,
  );
  return [
    ...nodeProblems(drawing),
    ...lineProblems(drawing),
    ...sharedProblems(drawing, routes),
    ...routeProblems(drawing, routes),
  ];
}
