import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { type PathGroup, PathGroups } from "./path-groups.tsx";
import type { PathStep } from "./path-list.tsx";
import { SideCard } from "./record.tsx";
import { UNBROKEN } from "./samples.ts";

const step = (
  name: string,
  state: PathStep["state"],
  other: Partial<PathStep> = {},
): PathStep => ({ id: `groups/${name}`, name, state, ...other });

const EACH: readonly PathGroup[] = [
  {
    id: "early",
    name: "4 stages before Tested",
    stand: "done",
    early: true,
    open: false,
    steps: ["Triage", "Plan", "Scoping", "Implement"].map((name) =>
      step(name, "done"),
    ),
  },
  {
    id: "tested",
    name: "Tested",
    stand: "done",
    open: false,
    steps: [step("Unit tests", "done"), step("Review", "done")],
    after: [step("Tidy", "done")],
  },
  {
    id: "merged",
    name: "Merged",
    stand: "wait",
    count: "0 of 2",
    open: true,
    steps: [
      step("Approve merge", "wait", { time: "4m", onPress: () => undefined }),
      step("Merge", "ahead"),
    ],
  },
  {
    id: "done",
    name: "Done",
    stand: "fail",
    count: "0 of 1",
    open: true,
    steps: [step("Checks on main", "fail", { note: "2 of 214 failed" })],
  },
];

const LONG: readonly PathGroup[] = EACH.map((group) => ({
  ...group,
  name: group.early ? group.name : `${group.name} ${UNBROKEN}`,
  open: true,
}));

const card = (title: string, groups: readonly PathGroup[]) => (
  <SideCard title={title}>
    <PathGroups groups={groups} />
  </SideCard>
);

const STATES: readonly BenchState[] = [
  {
    name: "each kind of row",
    draw: (surface) => card(`Groups, on ${surface}`, EACH),
  },
  {
    name: "hover",
    force: "hover",
    draw: (surface) => card(`Groups, hover, on ${surface}`, EACH.slice(0, 2)),
  },
  {
    name: "focus",
    force: "focus",
    draw: (surface) => card(`Groups, focus, on ${surface}`, EACH.slice(0, 2)),
  },
  {
    name: "open, long names",
    draw: (surface) => card(`Long groups, on ${surface}`, LONG),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "path-groups", title: "PathGroups", order: 313, states: STATES },
];
