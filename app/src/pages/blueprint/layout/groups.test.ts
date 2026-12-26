// @module-tag ordinary
/** The groups a factory's file names: which stages stand in a box, and what a closed one is. */
import { expect, test } from "vitest";
import { anyBlueprint, anyLabelled } from "./any-blueprint.ts";
import {
  GROUPED,
  LANDING,
  madeUpBlueprint,
  madeUpStage,
} from "./blueprints.ts";
import { problemsOf } from "./check.ts";
import type { Drawing } from "./geometry.ts";
import { layoutBlueprint } from "./layout.ts";
import { type Plan, readBlueprint } from "./routes.ts";

const PHONE = 375;

const groupsIn = (drawing: Drawing) =>
  drawing.nodes.filter((node) => node.kind === "group");
const stageOf = (drawing: Drawing, name: string) =>
  drawing.nodes.find((node) => node.stage === name);
const idsOf = (plan: Plan) =>
  [...readBlueprint(plan).values()].flatMap((read) =>
    read.groups.map((group) => group.id),
  );
/** Stages in a line, each with its label or none. */
const inLine = (labels: readonly (string | undefined)[]) =>
  madeUpBlueprint(
    { root: ["s0"] },
    labels.map((group, at) =>
      madeUpStage(
        `s${at}`,
        [at + 1 === labels.length ? "end" : `s${at + 1}`],
        group === undefined ? {} : { group },
      ),
    ),
  );

test("neighbours on the path with one label stand in one box with that name, in the path's order", () => {
  const drawing = layoutBlueprint(GROUPED);
  expect(problemsOf(drawing, GROUPED)).toEqual([]);
  expect(
    groupsIn(drawing).map(({ name, members, open }) => ({
      name: name.join(" "),
      members,
      open,
    })),
  ).toEqual([
    { name: "Build", members: ["implement", "review"], open: true },
    {
      name: "Prepare",
      members: ["pages-changed", "deliver", "walkthrough"],
      open: true,
    },
    { name: "Land", members: ["ship", "land", "merge"], open: true },
  ]);
});

test("a labelled stage that is next to no other of its label stays where it is, with a tag", () => {
  const drawing = layoutBlueprint(GROUPED);
  const without = layoutBlueprint(LANDING);
  // Beside the path, and under the end.
  for (const name of ["mended", "mend", "broken"]) {
    expect(stageOf(drawing, name)?.tag?.lines).toEqual(["Repair main"]);
    expect(stageOf(drawing, name)?.small).toBe(stageOf(without, name)?.small);
  }
  expect(stageOf(drawing, "implement")?.tag).toBeUndefined();
  expect(stageOf(drawing, "criteria")?.tag).toBeUndefined();
  // On the path, with another stage between it and the group.
  const apart = layoutBlueprint(inLine(["A", "A", undefined, "A"]));
  expect(groupsIn(apart).map((node) => node.members)).toEqual([["s0", "s1"]]);
  expect(stageOf(apart, "s3")?.tag?.lines).toEqual(["A"]);
  expect(stageOf(apart, "s2")?.tag).toBeUndefined();
});

test("a detour with another label stands outside of the box, in a wide window and in a narrow one", () => {
  // It leaves the first stage of the box and joins the second.
  const plan = madeUpBlueprint({ root: ["a"] }, [
    madeUpStage(
      "a",
      [{ to: "x", when: "It holds." }, { to: "in", when: "Or this." }, "b"],
      { group: "G" },
    ),
    madeUpStage("b", ["c"], { group: "G" }),
    madeUpStage("in", ["b"], { group: "G" }),
    madeUpStage("x", ["b"], { group: "Other" }),
    madeUpStage("c", ["end"]),
  ]);
  for (const narrow of [undefined, PHONE]) {
    const drawing = layoutBlueprint(plan, { narrow });
    // Among what is a problem: a stage in a box that is not one of its group.
    expect(problemsOf(drawing, plan)).toEqual([]);
    expect(groupsIn(drawing).map((node) => node.members)).toEqual([
      ["a", "b", "in"],
    ]);
    // Its line is there also when the other routes are not asked for.
    const line = drawing.lines.find((one) => one.routes.includes("root:a:0"));
    expect(line?.look).toBe("detour");
  }
});

test("a detour without a label is of the group of the stage it leaves, and goes into its block", () => {
  const plan = madeUpBlueprint({ root: ["a"] }, [
    madeUpStage("a", [{ to: "x", when: "It holds." }, "b"], { group: "G" }),
    madeUpStage("b", ["c"], { group: "G" }),
    // One detour, and one that leaves it.
    madeUpStage("x", [{ to: "y", when: "Or this." }, "b"]),
    madeUpStage("y", ["b"]),
    madeUpStage("c", [{ to: "z", when: "It holds." }, "end"]),
    madeUpStage("z", ["end"]),
  ]);
  for (const narrow of [undefined, PHONE]) {
    const open = layoutBlueprint(plan, { narrow });
    expect(problemsOf(open, plan)).toEqual([]);
    expect(groupsIn(open).map((node) => node.members)).toEqual([
      ["a", "b", "x", "y"],
    ]);
    const closed = layoutBlueprint(plan, {
      narrow,
      closed: new Set(["group:a"]),
    });
    expect(problemsOf(closed, plan)).toEqual([]);
    expect(closed.nodes.flatMap((node) => node.stage ?? [])).toEqual([
      "c",
      "z",
    ]);
    expect(groupsIn(closed)[0]?.block?.stages).toBe(4);
  }
});

test("a detour without a label makes no box around one stage alone", () => {
  const plan = madeUpBlueprint({ root: ["a"] }, [
    madeUpStage("a", [{ to: "x", when: "It holds." }, "end"], { group: "G" }),
    madeUpStage("x", ["end"]),
  ]);
  const drawing = layoutBlueprint(plan);
  expect(groupsIn(drawing)).toEqual([]);
  expect(stageOf(drawing, "a")?.tag?.lines).toEqual(["G"]);
});

test("a closed group is one card in its stages' place, and opening it brings them back", () => {
  const closed = new Set(["group:implement"]);
  const drawing = layoutBlueprint(GROUPED, { closed });
  expect(problemsOf(drawing, GROUPED)).toEqual([]);
  expect(groupsIn(drawing)[0]).toMatchObject({
    open: false,
    members: ["implement", "review"],
  });
  expect(stageOf(drawing, "implement")).toBeUndefined();
  // What only leaves the group and comes back to it is still there, with both of its ways.
  expect(stageOf(drawing, "mended")).toBeDefined();
  const ways = drawing.lines.filter((line) => line.look === "detour");
  expect(ways.flatMap((line) => line.routes)).toEqual(
    expect.arrayContaining(["root:implement:0", "root:mended:1"]),
  );
  expect(layoutBlueprint(GROUPED, { closed: new Set() })).toEqual(
    layoutBlueprint(GROUPED),
  );
});

test("without a label there is no box and no tag", () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const drawing = layoutBlueprint(anyBlueprint(seed));
    expect(groupsIn(drawing)).toEqual([]);
    expect(drawing.nodes.filter((node) => node.tag !== undefined)).toEqual([]);
  }
});

test("nothing is wrong with a drawing whatever is labelled, with every group open, closed, or some", () => {
  let boxes = 0;
  const wrong = Array.from({ length: 300 }, (_, seed) => {
    const plan = anyLabelled(seed + 1);
    const ids = idsOf(plan);
    boxes += ids.length;
    return [[], ids, ids.slice(0, 1)].flatMap((closed) =>
      [undefined, PHONE].flatMap((narrow) =>
        problemsOf(
          layoutBlueprint(plan, { narrow, closed: new Set(closed) }),
          plan,
        ).map(
          (problem) =>
            `${seed + 1} ${narrow ?? "wide"} ${closed.length} closed: ${problem}`,
        ),
      ),
    );
  });
  expect(boxes).toBeGreaterThan(100);
  expect(wrong.flat()).toEqual([]);
});
