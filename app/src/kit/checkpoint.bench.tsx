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
import { RUN_UNTIL, STOPPED } from "../pages/task/seed-checkpoint.ts";
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { RunUntil, StepsAhead, StopStats } from "./checkpoint.tsx";
import { CheckpointsPane } from "./checkpoint-pane.tsx";
import { CheckpointLine, PreApprovedLine } from "./gate-lines.tsx";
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
];

const CHECKPOINT_STATES: readonly BenchState[] = [
  {
    name: "Lines of what an answer let a task go past",
    draw: (surface) => (
      <StageList label={`Past, on ${surface}`}>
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
      </StageList>
    ),
  },
  {
    name: "What a stopped task did, and what is ahead",
    draw: () => (
      <>
        <StopStats stats={stop.stats}>
          The task went as far as the answer at <code>scoping</code> said.{" "}
          {stop.ran}
        </StopStats>
        <StepsAhead ahead={stop.ahead} />
      </>
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <>
        <StopStats
          stats={[
            { label: LONG, value: UNBROKEN },
            { label: "Checks", value: "None ran" },
          ]}
        >
          {LONG}
        </StopStats>
        <StepsAhead ahead={[{ name: UNBROKEN, kind: "gate", words: LONG }]} />
      </>
    ),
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
  {
    id: "checkpoint",
    title: "Checkpoint: past, ran and ahead",
    states: CHECKPOINT_STATES,
  },
  {
    id: "checkpoints-pane",
    title: "CheckpointsPane",
    states: PANE_STATES,
    narrow: true,
  },
];
