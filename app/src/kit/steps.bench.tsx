/** Rows with a mark: what happened to a thing in turn, and what was checked of it. */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { UNBROKEN } from "./samples.ts";
import { StepList } from "./steps.tsx";

const STATES: readonly BenchState[] = [
  {
    name: "a history",
    draw: (surface) => (
      <StepList
        label={`History, on the ${surface}`}
        steps={[
          {
            id: "dismissed",
            icon: "close",
            title: "Dismissed",
            note: "release-desk · 12m ago · applied by hand",
          },
          {
            id: "proposed",
            icon: "code",
            title: "Proposed",
            note: "foreman, in 2 turns · 8h ago",
          },
          {
            id: "started",
            icon: "clock",
            title: "Started",
            note: "release-desk, at a terminal · 8h ago",
          },
        ]}
      />
    ),
  },
  {
    name: "checks, one of them not built yet",
    draw: (surface) => (
      <StepList
        look="checks"
        label={`Checks, on the ${surface}`}
        steps={[
          {
            id: "control",
            icon: "check",
            tone: "ok",
            title: "No control loosened",
            note: "A proposal may not change what checks it.",
          },
          {
            id: "valid",
            icon: "check",
            tone: "ok",
            title: "The factory still validates",
          },
          {
            id: "refused",
            icon: "close",
            tone: "fail",
            title: "Turn 1 was refused",
            note: "permission: the change would allow git push",
          },
          {
            id: "merge",
            icon: "check",
            title: "Merges cleanly",
            off: true,
          },
        ]}
      />
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <StepList
        label={`Long history, on the ${surface}`}
        steps={[{ id: "long", icon: "clock", title: UNBROKEN, note: UNBROKEN }]}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "steps", title: "Steps", states: STATES },
];
