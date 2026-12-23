import {
  type BenchState,
  type BenchSection,
  ANYWHERE,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Card, Divider, Section } from "./card.tsx";
import { Tile } from "./icon.tsx";
import { Stack } from "./layout.tsx";
import { CountPill } from "./pill.tsx";
import { LONG } from "./samples.ts";

const CARD_STATES: readonly BenchState[] = [
  { name: "card", draw: () => <Card>Two checks ran and both passed.</Card> },
  { name: "card, long text", draw: () => <Card>{LONG}</Card> },
  { name: "card, empty", draw: () => <Card>{null}</Card> },
  {
    name: "card, a line",
    draw: () => <Card look="line">The runner is running.</Card>,
  },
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
    name: "section, over rows",
    draw: (surface) => (
      <Section
        title={`Waiting on ${surface}`}
        level={4}
        look="list"
        beside={<CountPill count={2} label="waiting" />}
      >
        Two tasks wait.
      </Section>
    ),
  },
  {
    name: "section, one of several things",
    draw: (surface) => (
      <Section
        title={`storefront on ${surface}`}
        level={4}
        look="thing"
        under="A quieter line"
        action={<Button size="small">Open</Button>}
      >
        Two tasks ran.
      </Section>
    ),
  },
  {
    name: "section, things with a tile in each tint",
    draw: (surface) => (
      <Stack gap="small">
        {[1, 2, 3, 4, 5, 6].map((tint) => (
          <Section
            key={tint}
            title={`storefront ${tint} on ${surface}`}
            level={4}
            look="thing"
            before={<Tile icon="factory" tint={tint} />}
            under="A quieter line"
            action={<Button size="small">Open</Button>}
            foot={tint === 1 ? "A line at its foot" : undefined}
          >
            Two tasks ran.
          </Section>
        ))}
      </Stack>
    ),
  },
  {
    name: "section, a group of cards",
    draw: (surface) => (
      <Section title={`Factories on ${surface}`} level={4} look="group">
        <Card>One of them</Card>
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
  {
    name: "divider, tight",
    draw: () => (
      <Card>
        Above
        <Divider tight />
        Below
      </Card>
    ),
  },
  {
    name: "divider, quiet",
    draw: () => (
      <Card>
        Above
        <Divider quiet />
        Below
      </Card>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "card",
    title: "Card and section",
    order: 160,
    states: CARD_STATES,
    ...ANYWHERE,
  },
];
