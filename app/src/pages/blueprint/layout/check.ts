/**
 * What must hold of every drawing, as a list of what does not: the tests of the layout ask it of
 * made-up blueprints, and of this repository's own factory and its examples.
 */
import type { MapBlueprintView } from "../../../../../src/ui/server/api-types.ts";
import {
  type Box,
  contains,
  type Drawing,
  type DrawnNode,
  overlaps,
  type Point,
} from "./geometry.ts";
import { stageId } from "./layout.ts";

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

function nodeProblems(drawing: Drawing): string[] {
  const problems: string[] = [];
  const boxes = drawing.nodes.filter((n) => !n.port);
  const whole = { x: 0, y: 0, w: drawing.width, h: drawing.height };
  const seen = new Set<string>();
  for (const node of drawing.nodes) {
    if (seen.has(node.id)) problems.push(`${node.id} is drawn twice`);
    seen.add(node.id);
    if (!contains(whole, node)) problems.push(`${node.id} is off the drawing`);
    if (node.scope === "root") continue;
    const card = drawing.nodes.find((n) => n.id === stageId(node.scope));
    if (card === undefined || !contains(card, node))
      problems.push(`${node.id} is not inside ${node.scope}`);
  }
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1))
      if (a.scope === b.scope && overlaps(a, b))
        problems.push(`${a.id} and ${b.id} overlap`);
  });
  return problems;
}

function edgeProblems(drawing: Drawing): string[] {
  const problems: string[] = [];
  const byScope = new Map<string, DrawnNode[]>();
  for (const node of drawing.nodes)
    if (!node.port)
      byScope.set(node.scope, [...(byScope.get(node.scope) ?? []), node]);
  const ids = new Set(drawing.nodes.map((n) => n.id));
  for (const edge of drawing.edges) {
    const { points } = edge;
    if (!ids.has(edge.from) || !ids.has(edge.to))
      problems.push(`${edge.id} leads to nothing`);
    if (points.length < 2) {
      problems.push(`${edge.id} has no line`);
      continue;
    }
    points.slice(1).forEach((b, i) => {
      const a = points[i] ?? b;
      if (a.x !== b.x && a.y !== b.y) problems.push(`${edge.id} runs askew`);
      for (const node of byScope.get(edge.scope) ?? [])
        if (crosses(between(a, b), inside(node)))
          problems.push(`${edge.id} crosses ${node.id}`);
    });
    const [beforeLast, last] = points.slice(-2);
    if (
      beforeLast !== undefined &&
      last !== undefined &&
      Math.abs(beforeLast.x - last.x) + Math.abs(beforeLast.y - last.y) < ARROW
    )
      problems.push(`${edge.id} has no room for its arrow`);
  }
  return problems;
}

/** Every transition the blueprint declares between things that exist. */
export function declaredTransitions(blueprint: MapBlueprintView): number {
  const inScope = new Map(blueprint.scopes.map((s) => [s.name, s.stages]));
  const drawn = (scope: string, to: string) =>
    to === "end" || (inScope.get(scope) ?? []).includes(to);
  let count = 0;
  for (const scope of blueprint.scopes)
    count += scope.start.filter(({ to }) => drawn(scope.name, to)).length;
  for (const stage of blueprint.stages)
    if ((inScope.get(stage.scope) ?? []).includes(stage.name))
      count += stage.to.filter(({ to }) => drawn(stage.scope, to)).length;
  return count;
}

/** What is wrong with `drawing` as the drawing of `blueprint`; nothing when it is right. */
export function problemsOf(
  drawing: Drawing,
  blueprint: MapBlueprintView,
): string[] {
  const transitions = drawing.edges.filter((e) => e.kind === "transition");
  const declared = declaredTransitions(blueprint);
  return [
    ...nodeProblems(drawing),
    ...edgeProblems(drawing),
    ...(transitions.length === declared
      ? []
      : [`${transitions.length} of ${declared} transitions are drawn`]),
  ];
}
