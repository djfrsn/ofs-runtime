/**
 * The parts for checkpoints, each through the pages' own reading of an answer
 * (`pages/task/checkpoint-read.ts`, `pages/blueprint/checkpoints.ts`): what the workbench shows is
 * what a page shows of a real answer. The answers are made up (`pages/task/seed-checkpoint.ts`,
 * `pages/blueprint/seed-checkpoints.ts`).
 */
import { minutesAgo } from "../data/made-up.ts";
import { paneOf, readCheckpoints } from "../pages/blueprint/checkpoints.ts";
import { BLUEPRINT_CHECKPOINTS } from "../pages/blueprint/seed-checkpoints.ts";
import {
  passedOf,
  readRunUntil,
  readTaskCheckpoints,
  NO_TARGET,
  runUntilOf,
  stopOf,
} from "../pages/task/checkpoint-read.ts";
import {
  RUN_UNTIL,
  RUN_UNTIL_NONE,
  STOPPED,
} from "../pages/task/seed-checkpoint.ts";
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { CheckpointCard, RunUntil, RunUntilNone } from "./checkpoint.tsx";
import { CheckpointsPane } from "./checkpoint-pane.tsx";
import { Command } from "./command.tsx";
import { GateText, LockedNote, OffButton } from "./gate-card.tsx";
import { CheckpointLine, PreApprovedLine } from "./gate-lines.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";

function read<T>(data: T | null | undefined): T {
  if (data === undefined || data === null)
    throw new Error("a made-up answer cannot be read");
  return data;
}

const until = read(readRunUntil(RUN_UNTIL));
const task = read(readTaskCheckpoints(STOPPED));
const pane = paneOf(read(readCheckpoints(BLUEPRINT_CHECKPOINTS)));
const stop = stopOf(read(task.stop), minutesAgo(0));

const ITERATE = "Iterate at Security check…";
const NEXT = "Continue to next stage";
const END = "Continue to the pull request";

const LiveActions = () => (
  <>
    <Button look="ghost">
      <RecordIcon name="back" />
      {ITERATE}
    </Button>
    <Button look="secondary">{NEXT}</Button>
    <Button look="primary">{END}</Button>
  </>
);

const WHY = "This control room cannot answer this gate";

/** The card is a landmark, whose name is its own on the page: each has its surface in it. */
const Card = (props: { readonly on: string; readonly off?: boolean }) => (
  <CheckpointCard
    name={`${stop.name}-${props.on}`}
    stopped={stop.stopped}
    stats={stop.stats}
    ahead={stop.ahead}
    beside={<Button look="link">Every answer and target</Button>}
    actions={
      props.off === true ? (
        <>
          <OffButton text={ITERATE} why={WHY} />
          <OffButton look="secondary" text={NEXT} why={WHY} />
          <OffButton look="primary" text={END} why={WHY} />
        </>
      ) : (
        <LiveActions />
      )
    }
    under={
      props.off === true && (
        <>
          <Command look="quiet" command="ofs answer g-stop1 continue" />
          <LockedNote text="This control room was started with --read-only: it changes nothing." />
        </>
      )
    }
  >
    The task went as far as the answer at <code>scoping</code> said. {stop.ran}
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
        {task.preApproved.map(({ gateId, gate, byGate, to }) => (
          <PreApprovedLine
            key={gateId}
            name={gate}
            at={<code>{byGate}</code>}
            to={<code>{to}</code>}
            answer={{ kind: "inside", path: "workbench" }}
          />
        ))}
        {passedOf(task).map(({ name, words }) => (
          <CheckpointLine key={name} name={name} words={words} />
        ))}
        <li>
          <Card on={surface} />
        </li>
      </StageList>
    ),
  },
  {
    name: "Long text",
    draw: (surface) => (
      <CheckpointCard
        name={`${UNBROKEN}-${surface}`}
        stopped="Stopped 4m ago"
        note={<GateText label={LONG} text={UNBROKEN} />}
        stats={[
          { label: LONG, value: UNBROKEN },
          { label: "Checks", value: "None ran" },
        ]}
        ahead={[{ name: UNBROKEN, kind: "gate", words: LONG }]}
        beside={<Button look="link">Every answer and target</Button>}
        actions={<LiveActions />}
      >
        {LONG}
      </CheckpointCard>
    ),
  },
  {
    name: "Read only: every control off",
    draw: (surface) => <Card on={`off-${surface}`} off />,
  },
];

const PANE_STATES: readonly BenchState[] = [
  {
    name: "A blueprint with checkpoints",
    draw: () => <CheckpointsPane {...pane} />,
  },
  {
    name: "A gate that asks a person, and no lines of a file",
    draw: () => (
      <CheckpointsPane
        checkpoints={pane.checkpoints.slice(0, 1)}
        gates={[
          {
            id: "a",
            gate: "scoping",
            place: "after Triage",
            rule: "no",
            why: "The file names no answer for it: it asks a person.",
          },
        ]}
      />
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <CheckpointsPane
        checkpoints={[
          { name: UNBROKEN, place: LONG, placeKnown: LONG, count: "12 tasks" },
        ]}
        gates={[
          { id: "a", gate: UNBROKEN, place: LONG, rule: "yes", why: LONG },
        ]}
        source={{ file: "factory.yaml", text: `${UNBROKEN}: ${LONG}` }}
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
