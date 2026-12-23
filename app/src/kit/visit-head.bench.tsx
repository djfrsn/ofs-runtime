import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { StatusPill } from "./pill.tsx";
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
        state={<StatusPill state="ok" word="Completed" mark="dot" />}
        of="visit 1 of 4"
        summary="Implement: toggle, flag and settings copy"
        worker="lifecycle-worker"
        facts={[
          "on claude-code · opus",
          "21m 5s",
          "$0.61",
          "412k in / 38k out tokens",
        ]}
      />
    ),
  },
  {
    name: "head, running, little known",
    draw: () => (
      <VisitHead
        back={{ text: "push-opt-in", to: "#task" }}
        name="implement"
        state={<StatusPill state="run" word="Running" mark="dot" live />}
        of="visit 2"
        facts={["for 3m"]}
      />
    ),
  },
  {
    name: "head, long text",
    draw: () => (
      <VisitHead
        back={{ text: UNBROKEN, to: "#task" }}
        name={UNBROKEN}
        state={<StatusPill state="fail" word="Failed" mark="dot" />}
        of="visit 4 of 4"
        summary={LONG}
        worker={UNBROKEN}
        facts={[LONG, UNBROKEN]}
      />
    ),
  },
  {
    name: "stages",
    draw: (surface) => (
      <VisitStages
        title={`Stages in this task, on ${surface}`}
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
