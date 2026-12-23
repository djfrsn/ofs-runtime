import { expect, test } from "vitest";
import { NESTED } from "./layout/blueprints.ts";
import { layoutBlueprint } from "./layout/layout.ts";
import { diagramOf } from "./model.ts";
import { madeUpLive } from "./seed.ts";

const drawn = layoutBlueprint(NESTED);
const live = madeUpLive(NESTED);

test("a chosen transition: its way is lit back through the gate to its stage, and the rest is fainter", () => {
  const way = diagramOf(NESTED, drawn, live, "work:triage:0");
  expect(way.lines.filter((line) => line.lit).map((line) => line.id)).toEqual([
    "link:gate:triage/scoping",
    "work:triage:0",
  ]);
  expect(way.lines.every((line) => line.lit !== line.faded)).toBe(true);
  // The boxes it joins and the gate it passes stay as they are, and so does the card of its scope.
  expect(
    way.nodes.filter((one) => one.faded !== true).map((one) => one.id),
  ).toEqual(["stage:triage", "gate:triage/scoping", "stage:spec"]);
  expect(way.cards.map((card) => [card.active, card.faded])).toEqual([
    [true, false],
  ]);
});

test("with a stage chosen, or nothing, nothing is fainter and no line is lit", () => {
  for (const chosen of ["stage:spec", undefined]) {
    const parts = diagramOf(NESTED, drawn, live, chosen);
    expect(parts.nodes.some((one) => one.faded)).toBe(false);
    expect(parts.cards.some((card) => card.faded)).toBe(false);
    expect(parts.lines.some((line) => line.faded || line.lit)).toBe(false);
  }
});
