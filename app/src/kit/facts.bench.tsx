import type { BenchState } from "../workbench/bench.tsx";
import { Fact, Facts, SlotsFact } from "./facts.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

export const FACTS_STATES: readonly BenchState[] = [
  {
    name: "Lead",
    draw: () => (
      <Facts>
        <Fact state="ok" alive value="Runner running" />
        <SlotsFact used={2} of={4} />
        <Fact label="3 queued" />
      </Facts>
    ),
  },
  {
    name: "Note",
    draw: () => (
      <Facts look="note">
        <Fact label="Last task 6 days ago" />
        <Fact label="38 tasks" />
      </Facts>
    ),
  },
  {
    name: "Mono",
    draw: () => (
      <Facts look="mono">
        <Fact label="storefront" />
        <Fact label="storefront-api" />
      </Facts>
    ),
  },
  {
    name: "Label and value",
    draw: () => (
      <Facts look="small">
        <Fact label="Cost today" value="$4.20" />
      </Facts>
    ),
  },
  {
    name: "More slots than pips",
    draw: () => (
      <Facts>
        <SlotsFact used={3} of={12} />
      </Facts>
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <Facts>
        <Fact label={LONG} />
        <Fact value={UNBROKEN} />
      </Facts>
    ),
  },
];
