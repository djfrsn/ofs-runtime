import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { Fact, Facts, SlotsFact } from "./facts.tsx";
import { Stack } from "./layout.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const FACTS_STATES: readonly BenchState[] = [
  {
    name: "Lead",
    draw: () => (
      <Facts>
        <Fact state="ok" alive value="Runner running" />
        <SlotsFact used={2} of={4} />
        <Fact value="3" unit="queued" />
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
    name: "Apart, with no dot",
    draw: () => (
      <Stack gap="small">
        <Facts look="small" between="gap">
          <Fact label="Parallel tasks" value="4" />
          <Fact label="Change" />
        </Facts>
        <Facts look="small" between="wide">
          <Fact label="Cost today" value="$4.20" />
          <Fact label="Last 7 days" value="$37.85" />
        </Facts>
      </Stack>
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

export const SECTIONS: readonly BenchSection[] = [
  { id: "facts", title: "Facts", order: 320, states: FACTS_STATES },
];
