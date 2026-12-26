import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Row } from "./layout.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import {
  Reader,
  type ShownStart,
  StartChip,
  StarterChip,
  StartName,
} from "./start-mark.tsx";

const start = (
  kind: ShownStart["kind"],
  name: string,
  more?: string,
): ShownStart => ({ kind, name, more, detail: `Started by ${name}` });

const STARTS: readonly ShownStart[] = [
  start("person", "release-desk"),
  start("person", "sam"),
  start("person", "sam", "CLI"),
  start("agent", "Agent", "CLI"),
  start("agent", "Agent", "MCP"),
  start("agent", "foreman-bot"),
  start("automation", "nightly-tests", "Schedule"),
  start("automation", "fix-labelled-issues", "#7"),
  start("automation", "nightly-tests", "Run now"),
];

const chips = (starts: readonly ShownStart[]) => (
  <Reader value="release-desk">
    <Row>
      {starts.map((one) => (
        <StartChip key={`${one.name} ${one.more}`} start={one} />
      ))}
    </Row>
  </Reader>
);

const STATES: readonly BenchState[] = [
  { name: "chips", draw: () => chips(STARTS) },
  {
    name: "in a line of text",
    draw: () => (
      <Reader value="release-desk">
        {STARTS.map((one) => (
          <p key={`${one.name} ${one.more}`}>
            Started by <StartName start={one} /> · 18m ago
          </p>
        ))}
      </Reader>
    ),
  },
  {
    name: "beside a state",
    draw: () => (
      <Reader value="release-desk">
        <Row>
          {STARTS.slice(0, 6).map((one) => (
            <StarterChip key={`${one.name} ${one.more}`} start={one} />
          ))}
        </Row>
      </Reader>
    ),
  },
  {
    name: "beside a state, long text",
    draw: () => <StarterChip start={start("automation", UNBROKEN)} />,
  },
  {
    name: "long text",
    draw: () =>
      chips([
        start("automation", UNBROKEN, "#7"),
        start("person", LONG, "CLI"),
      ]),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "start-mark",
    title: "StartChip, StartName, StarterChip",
    states: STATES,
  },
];
