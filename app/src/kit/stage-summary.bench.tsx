import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { RanOn } from "./agent-mark.tsx";
import { LineCounts } from "./commits.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageSummary } from "./stage-summary.tsx";

const by = (cost: string) => [
  { id: "model", said: <RanOn adapter="claude-code" model="opus" /> },
  { id: "worker", said: "Lifecycle worker" },
  { id: "cost", said: cost },
];

const STATES: readonly BenchState[] = [
  {
    name: "a change",
    draw: (surface) => (
      <StageSummary
        label={`A change, on ${surface}`}
        lead={<p>The settings page has a toggle for push notifications.</p>}
        facts={[
          {
            label: "Files",
            value: (
              <>
                3 <LineCounts added={114} removed={4} />
              </>
            ),
          },
        ]}
        by={by("$0.61")}
      />
    ),
  },
  {
    name: "a verdict",
    draw: (surface) => (
      <StageSummary
        label={`A verdict, on ${surface}`}
        lead="Changes requested"
        mark="bad"
        facts={[
          { label: "Criteria", value: "2 of 3 met" },
          { label: "Findings", value: "1" },
        ]}
        list={<p>The toggle is on before a person chose it.</p>}
        by={by("$0.12")}
      />
    ),
  },
  {
    name: "running",
    draw: (surface) => (
      <StageSummary label={`At work, on ${surface}`} lead="Running npm test" />
    ),
  },
  {
    name: "a person's answer",
    draw: (surface) => (
      <StageSummary
        label={`A person, on ${surface}`}
        lead="Ship it?"
        facts={[{ label: "Answer", value: "Ship" }]}
        by={[{ id: "person", said: "sam" }]}
        byIcon="person"
      />
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <StageSummary
        label={`Long text, on ${surface}`}
        lead={LONG}
        mark="good"
        facts={[{ label: "Reason", value: UNBROKEN }]}
        by={[
          { id: "worker", said: UNBROKEN },
          { id: "cost", said: LONG },
        ]}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "stage-summary", title: "StageSummary", states: STATES },
];
