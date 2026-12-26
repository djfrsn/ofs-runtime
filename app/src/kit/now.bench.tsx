import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Row, Stack } from "./layout.tsx";
import { NowCard, NowLine, type NowWords } from "./now.tsx";
import { EACH_NOW, LONG_NOW } from "./now-samples.ts";

const cards = (all: readonly NowWords[]) => (
  <Row>
    {all.map((words) => (
      <NowCard key={`${words.state} ${words.now}`} words={words} />
    ))}
  </Row>
);

const lines = (all: readonly NowWords[]) => (
  <Stack>
    {all.map((words) => (
      <NowLine key={`${words.state} ${words.now}`} words={words} />
    ))}
  </Stack>
);

const STATES: readonly BenchState[] = [
  { name: "each state, as a card", draw: () => cards(EACH_NOW) },
  { name: "each state, on a line", draw: () => lines(EACH_NOW) },
  { name: "long text, as a card", draw: () => cards(LONG_NOW) },
  { name: "long text, on a line", draw: () => lines(LONG_NOW) },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "now", title: "NowCard, NowLine", states: STATES },
];
