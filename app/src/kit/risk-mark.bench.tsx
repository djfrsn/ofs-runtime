import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { RiskMark, type ShownRisk } from "./risk-mark.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const RISKS: readonly ShownRisk[] = [
  {
    level: "low",
    means: "No reviewer.",
    why: "It changes docs/search.md only.",
  },
  {
    level: "medium",
    means: "One reviewer.",
    why: "No rule names these files.",
  },
  {
    level: "high",
    means: "One reviewer, on a stronger model.",
    why: "It changes package.json.",
  },
];

/** Each beside its level: a state of the workbench has words, and the mark has none. */
const each = () =>
  RISKS.map((risk) => (
    <p key={risk.level}>
      {risk.level} <RiskMark risk={risk} />
    </p>
  ));

const RISK_MARK_STATES: readonly BenchState[] = [
  {
    name: "Each level",
    draw: each,
  },
  {
    name: "Focus",
    force: "focus",
    draw: each,
  },
  ...RISKS.map((risk) => ({
    name: `Its words, ${risk.level}`,
    draw: () => (
      <div className="bench-room">
        <RiskMark risk={risk} open />
      </div>
    ),
  })),
  {
    name: "Its words, long text",
    draw: () => (
      <div className="bench-room">
        <RiskMark risk={{ level: "high", means: LONG, why: UNBROKEN }} open />
      </div>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "risk-mark",
    title: "Risk of a change",
    order: 402,
    states: RISK_MARK_STATES,
  },
];
