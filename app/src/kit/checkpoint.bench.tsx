/**
 * The parts for checkpoints, each through the page's own reading of an answer
 * (`pages/task/checkpoint-read.ts`): what the workbench shows is what a page shows of a real
 * answer. The answers are made up (`pages/task/seed-checkpoint.ts`): the one of a gate's ways has
 * the shape the server gives, the others are of reads that are not served yet, whose controls
 * `live` draws as they will be and the last state of each draws off, as a page may show them today.
 */
import { minutesAgo } from "../data/made-up.ts";
import {
  paneOf,
  passedOf,
  preApprovedOf,
  readBlueprintCheckpoints,
  readRunUntil,
  readTaskCheckpoints,
  NO_TARGET,
  runUntilOf,
  stopOf,
} from "../pages/task/checkpoint-read.ts";
import {
  BLUEPRINT_CHECKPOINTS,
  RUN_UNTIL,
  RUN_UNTIL_NONE,
  STOPPED,
} from "../pages/task/seed-checkpoint.ts";
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { CheckpointCard, RunUntil, RunUntilNone } from "./checkpoint.tsx";
import { CheckpointsPane } from "./checkpoint-pane.tsx";
import { CheckpointLine, PreApprovedLine } from "./gate-lines.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";

function read<T>(data: T | undefined): T {
  if (data === undefined) throw new Error("a made-up answer cannot be read");
  return data;
}

const until = read(readRunUntil(RUN_UNTIL));
const task = read(readTaskCheckpoints(STOPPED));
const pane = paneOf(read(readBlueprintCheckpoints(BLUEPRINT_CHECKPOINTS)));
const stop = read(stopOf(task, minutesAgo(0)));

const Card = (props: { readonly live?: boolean }) => (
  <CheckpointCard
    name={stop.name}
    stopped={stop.stopped}
    stats={stop.stats}
    ahead={stop.ahead}
    iterate={stop.iterate}
    note={
      stop.stillStops !== undefined && (
        <>
          <code>{stop.stillStops}</code> will still stop for you.
        </>
      )
    }
    live={props.live}
  >
    The task went as far as you asked at <code>{stop.sinceGate}</code>. The
    change is implemented and <code>security-check</code> is clean. Continue it
    to review, or send {stop.iterate} back with a note.
  </CheckpointCard>
);

/** The choice under the answer `choice` with `to` chosen, as the form of a gate draws it. */
const under = (choice: string, to: string) =>
  read(runUntilOf(until, choice, to));

const RUN_UNTIL_STATES: readonly BenchState[] = [
  {
    name: "Chosen: no target",
    draw: () => <RunUntil {...under("approve", NO_TARGET)} />,
  },
  ...["next", "ready-for-review", "pull-request"].map(
    (to): BenchState => ({
      name: `Chosen: ${to}`,
      draw: () => <RunUntil {...under("approve", to)} />,
    }),
  ),
  {
    name: "A target this answer cannot name",
    draw: () => <RunUntil {...under("iterate", "ready-for-review")} />,
  },
  {
    name: "Off: only a person chooses",
    draw: () => (
      <RunUntil
        {...under("approve", NO_TARGET)}
        locked={{
          why: "Only a person says how far a task runs. From a person's terminal, for example:",
          command: "ofs answer g-scope1 approve --to next",
        }}
      />
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <RunUntil
        targets={[
          { id: "a", label: UNBROKEN, sub: UNBROKEN, recommended: true },
          { id: "b", label: LONG, sub: LONG },
          { id: "c", label: UNBROKEN, sub: LONG, off: LONG },
        ]}
        chosen="a"
        summary={LONG}
        steps={[
          {
            name: UNBROKEN,
            kind: "gate",
            words: "human gate",
            does: "preapproved",
            sub: LONG,
          },
          { name: UNBROKEN, kind: "stage", words: "stage", does: "later" },
        ]}
        locked={{ why: LONG, command: `ofs answer ${UNBROKEN}` }}
      />
    ),
  },
  {
    name: "A gate that takes no target",
    draw: () => <RunUntilNone why={RUN_UNTIL_NONE.none ?? ""} />,
  },
];

const CHECKPOINT_STATES: readonly BenchState[] = [
  {
    name: "A task stopped at a checkpoint",
    draw: (surface) => (
      <StageList label={`Stopped, on ${surface}`}>
        {preApprovedOf(task).map(({ name, at, to }) => (
          <PreApprovedLine key={name} name={name} at={at} to={to} />
        ))}
        {passedOf(task).map(({ name, words }) => (
          <CheckpointLine key={name} name={name} words={words} />
        ))}
        <li>
          <Card live />
        </li>
      </StageList>
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <CheckpointCard
        name={UNBROKEN}
        stopped="Stopped 4m ago"
        stats={[
          { label: LONG, value: UNBROKEN },
          { label: "Checks", value: "None ran" },
        ]}
        ahead={[{ name: UNBROKEN, kind: "gate", words: LONG }]}
        iterate={UNBROKEN}
        note={LONG}
        live
      >
        {LONG}
      </CheckpointCard>
    ),
  },
  {
    name: "Not built yet: every control off",
    draw: () => <Card />,
  },
];

const PANE_STATES: readonly BenchState[] = [
  {
    name: "A blueprint with checkpoints",
    draw: () => <CheckpointsPane {...pane} />,
  },
  {
    name: "Long text",
    draw: () => (
      <CheckpointsPane
        checkpoints={[{ name: UNBROKEN, place: LONG, count: "12 tasks" }]}
        gates={[{ gate: UNBROKEN, rule: "yes", why: LONG }]}
        file="factory.yaml"
        text={`${UNBROKEN}: ${LONG}`}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "run-until", title: "RunUntil", states: RUN_UNTIL_STATES },
  { id: "checkpoint", title: "CheckpointCard", states: CHECKPOINT_STATES },
  {
    id: "checkpoints-pane",
    title: "CheckpointsPane",
    states: PANE_STATES,
    narrow: true,
  },
];
