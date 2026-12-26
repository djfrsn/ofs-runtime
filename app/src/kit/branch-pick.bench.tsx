import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { BranchPick } from "./branch-pick.tsx";
import { UNBROKEN } from "./samples.ts";

const NAMES = [
  "main",
  "nightly",
  "release/2.0",
  "release/2.1",
  "release/2.1-hotfix",
  ...Array.from({ length: 2400 }, (_, at) => `work/task-${at + 1}`),
];

const pick = (other: Partial<Parameters<typeof BranchPick>[0]> = {}) => (
  <BranchPick
    picked={{ by: "person" }}
    usual="main"
    branches={NAMES}
    gone={false}
    onPick={() => undefined}
    {...other}
  />
);

/** Held open in a room of its own, so that no two lie over one another. */
const opened = (other: Partial<Parameters<typeof BranchPick>[0]> = {}) => (
  <div className="bench-room" data-size="list">
    {pick({ held: {}, ...other })}
  </div>
);

const RELEASE = { by: "person", branch: "release/2.1" } as const;
const WITHOUT = NAMES.filter((name) => name !== RELEASE.branch);
const LONG = `release/${UNBROKEN}`;

const STATES: readonly BenchState[] = [
  { name: "the usual branch", draw: () => pick() },
  { name: "another branch", draw: () => pick({ picked: RELEASE }) },
  {
    name: "lands in another",
    draw: () => pick({ picked: { ...RELEASE, landsIn: "main" } }),
  },
  { name: "the agent's choice", draw: () => pick({ picked: { by: "agent" } }) },
  { name: "no branch known", draw: () => pick({ usual: undefined }) },
  {
    name: "no longer there",
    draw: () => pick({ picked: RELEASE, gone: true }),
  },
  {
    name: "long names",
    draw: () =>
      pick({ picked: { by: "person", branch: LONG, landsIn: "main" } }),
  },
  { name: "open", draw: () => opened() },
  {
    name: "open, searched",
    draw: () => opened({ picked: RELEASE, held: { typed: "rel" } }),
  },
  {
    name: "open, nothing found",
    draw: () => opened({ held: { typed: "relaese" } }),
  },
  {
    name: "open, the agent's choice",
    draw: () => opened({ picked: { by: "agent" } }),
  },
  {
    name: "open, not loaded yet",
    draw: () => opened({ branches: undefined }),
  },
  {
    name: "open, not answered",
    draw: () => opened({ branches: undefined, failed: true }),
  },
  {
    name: "open, no longer there",
    draw: () => opened({ picked: RELEASE, gone: true, branches: WITHOUT }),
  },
  {
    name: "open, no longer there to land in",
    draw: () =>
      opened({
        picked: { by: "person", landsIn: RELEASE.branch },
        gone: true,
        branches: WITHOUT,
      }),
  },
  {
    name: "open, long names",
    draw: () =>
      opened({
        picked: { by: "person", branch: LONG },
        branches: ["main", LONG],
      }),
  },
  {
    name: "open, where it lands",
    draw: () => opened({ picked: RELEASE, held: { landing: true } }),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "branch-pick",
    title: "Branch pick",
    order: 106,
    states: STATES,
    on: ["window", "card"],
  },
];
