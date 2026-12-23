/** Variants of existing parts that the Self-improvement page was the first to need. */
import type { BenchState } from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Section } from "./card.tsx";
import { Icon } from "./icon.tsx";
import { Text } from "./text.tsx";

export const IMPROVEMENT_PARTS_STATES: readonly BenchState[] = [
  {
    name: "Button, medium",
    draw: () => (
      <>
        <Button size="medium">Configure</Button>{" "}
        <Button look="primary" size="medium">
          <Icon name="play" />
          Run now
        </Button>
      </>
    ),
  },
  {
    name: "Button, medium, off",
    draw: () => (
      <Button look="primary" size="medium" aria-disabled>
        <Icon name="play" />
        Run now
      </Button>
    ),
  },
  {
    name: "Section, list with a larger head",
    draw: () => (
      <Section title="Proposals" look="list" head="larger">
        <Text text="Its rows." />
      </Section>
    ),
  },
];
