import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Row } from "./layout.tsx";
import {
  PullMark,
  PullNamed,
  PullTally,
  type ShownChecks,
  type ShownPull,
} from "./pull-mark.tsx";
import {
  EACH_PULL,
  FAILED,
  LONG_PULL,
  PARTLY,
  PASSED,
  pullOf,
  RUNNING,
  THIRTEEN,
  TWO,
  WAITING,
} from "./pull-samples.ts";

const marks = () => (
  <Row>
    {EACH_PULL.map((pull) => (
      <PullMark key={pull.number} pull={pull} />
    ))}
  </Row>
);

const tallies = (all: readonly ShownChecks[]) => () => (
  <Row>
    {all.map((checks) => (
      <PullTally
        key={checks.list.map(({ look }) => look).join()}
        checks={checks}
      />
    ))}
  </Row>
);

const both = (pull: ShownPull) => () => <PullNamed pull={pull} />;

/** A card that is kept shown, over room of its own. */
const card = (name: string, pull: ShownPull): BenchState => ({
  name,
  draw: () => (
    <div className="bench-room" data-size="large">
      <PullMark pull={pull} open />
    </div>
  ),
});

const list = (name: string, checks: ShownChecks): BenchState => ({
  name,
  draw: () => (
    <div className="bench-room" data-size="large">
      <PullTally checks={checks} open />
    </div>
  ),
});

const STATES: readonly BenchState[] = [
  { name: "Every state", draw: marks },
  { name: "Hover", force: "hover", draw: both(pullOf(143, "running")) },
  { name: "Focus", force: "focus", draw: both(pullOf(143, "running")) },
  { name: "Pressed", force: "pressed", draw: both(pullOf(143, "running")) },
  {
    name: "Checks: waiting, running, one failed, all passed",
    draw: tallies([WAITING, RUNNING, FAILED, PASSED]),
  },
  { name: "Two checks and thirteen", draw: tallies([TWO, THIRTEEN]) },
  { name: "Long text", draw: both(LONG_PULL) },
];

const CARDS: readonly BenchState[] = [
  card("Its card", pullOf(143, "running")),
  card("Its card, merged", pullOf(146, "merged")),
  card("Its card, title and size not known", {
    number: 148,
    state: "open",
    url: "https://example.com/pull/148",
    head: "ofs/checkout-limits",
    age: "As of 3h ago",
  }),
  card("Its card, long text", LONG_PULL),
  list("Its checks", RUNNING),
  list("Its checks, not all read", PARTLY),
  list("Its checks, none read", { list: [], unread: 4 }),
  list("Its checks, thirteen", THIRTEEN),
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "pull-mark", title: "PullMark and PullTally", states: STATES },
  {
    id: "pull-mark-cards",
    title: "The cards of a pull request",
    states: CARDS,
    on: ["window"],
  },
];
