import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { VisitHead, VisitStages, type VisitStep } from "./visit-head.tsx";

const step = (
  name: string,
  end: VisitStep["end"],
  other: Partial<VisitStep> = {},
): VisitStep => ({
  id: name,
  name,
  end,
  to: `#${name}`,
  here: false,
  ...other,
});

const STATES: readonly BenchState[] = [
  {
    name: "head",
    draw: () => (
      <VisitHead
        back={{ text: "push-opt-in", to: "#task" }}
        name="implement"
        look={{ icon: "implement", hue: "implement" }}
        state="Completed in 21m 5s"
        end="done"
      />
    ),
  },
  {
    name: "head, running",
    draw: () => (
      <VisitHead
        back={{ text: "push-opt-in", to: "#task" }}
        name="implement"
        state="Running for 3m"
        end="run"
      />
    ),
  },
  {
    name: "head, long text",
    draw: () => (
      <VisitHead
        back={{ text: UNBROKEN, to: "#task" }}
        name={UNBROKEN}
        state={LONG}
        end="fail"
      />
    ),
  },
  {
    name: "stages",
    draw: (surface) => (
      <VisitStages
        title={`Stages, on ${surface}`}
        steps={[
          step("research", "done"),
          step("implement", "fail", { again: "visit 1" }),
          step("implement", "done", {
            id: "implement-2",
            again: "visit 2",
            here: true,
          }),
          step("review", "run"),
          step("deliver", "none"),
          step(UNBROKEN, "done", { again: "visit 12" }),
        ]}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "visit-head", title: "VisitHead", states: STATES },
];
