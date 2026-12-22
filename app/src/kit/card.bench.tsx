import type { BenchState } from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Card, Divider, Section } from "./card.tsx";
import { LONG } from "./samples.ts";

export const CARD_STATES: readonly BenchState[] = [
  { name: "card", draw: () => <Card>Two checks ran and both passed.</Card> },
  { name: "card, long text", draw: () => <Card>{LONG}</Card> },
  { name: "card, empty", draw: () => <Card>{null}</Card> },
  {
    name: "section",
    draw: (surface) => (
      <Section title={`Checks on ${surface}`} level={4}>
        Two checks ran and both passed.
      </Section>
    ),
  },
  {
    name: "section, with a control",
    draw: (surface) => (
      <Section
        title={`Runners on ${surface}`}
        level={4}
        action={<Button dense>Add</Button>}
      >
        One runner is idle.
      </Section>
    ),
  },
  {
    name: "section, compact",
    draw: (surface) => (
      <Section title={`Counts on ${surface}`} level={4} compact>
        Two tasks ran.
      </Section>
    ),
  },
  {
    name: "section, long text",
    draw: (surface) => (
      <Section title={`${LONG} on ${surface}`} level={4}>
        {LONG}
      </Section>
    ),
  },
  {
    name: "divider",
    draw: () => (
      <Card>
        Above
        <Divider />
        Below
      </Card>
    ),
  },
];
