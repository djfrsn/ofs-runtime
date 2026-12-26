/** Beside a visit in depth: the visits of the task in their order, and the facts about this one. */
import { type FactRow, FactRows, SideCard } from "../../kit/record.tsx";
import type { StageEnd } from "../../kit/stage-list.tsx";
import {
  type VisitEnd,
  VisitStages,
  type VisitStep,
} from "../../kit/visit-head.tsx";
import type { VisitDepthData } from "./depth-reads.ts";
import { clockText, usageText } from "./event-words.ts";
import { taskPlaceAddress } from "./place.ts";
import {
  type AnsweredGateData,
  attemptsAllowed,
  type BlueprintData,
  type TaskData,
  type VisitData,
} from "./reads.ts";
import { visitRows } from "./rows.ts";
import { stageLook } from "./stage-look.ts";
import { stageName } from "../../kit/stage-words.ts";
import { workedIn } from "./visit-kind.ts";
import type { Asked } from "./visit-left.tsx";
import { between, durationText } from "./words.ts";

/** The mark of how a visit ended. */
export const END = {
  done: "done",
  fail: "fail",
  run: "run",
  paused: "none",
  wait: "none",
  held: "none",
  stopped: "none",
  idle: "none",
} satisfies Readonly<Record<StageEnd, VisitEnd>>;

/** What became of each visit of the task, in their order. */
export function visitEnds(task: TaskData, now: string): readonly StageEnd[] {
  return visitRows(task, now).map(
    ({ entries }) =>
      entries.find((entry) => entry.kind === "stage")?.end ?? "idle",
  );
}

/** Every visit of the task as a step of the list, the open one marked. */
function stepsOf(
  task: TaskData,
  now: string,
  open: number | undefined,
  blueprint: BlueprintData | null,
): VisitStep[] {
  const ends = visitEnds(task, now);
  return task.stageVisits.map((visit, at) => ({
    id: `${visit.stage}/${visit.visit}/${at}`,
    name: visit.stage,
    again: nearLimit(
      visit.visit,
      blueprint?.stages.find(({ name }) => name === visit.stage)?.maxVisits,
    )
      ? `visit ${visit.visit}`
      : undefined,
    look: stageLook(visit.stage),
    end: END[ends[at] ?? "idle"],
    to: taskPlaceAddress(task.factory.id, task.id, { stage: at + 1 }),
    here: at + 1 === open,
  }));
}

/**
 * Whether the number of a visit is worth saying: only for one close to the most its stage may
 * have, the last of them or the one before. A stage without a limit has none to be close to.
 */
export const nearLimit = (visit: number, most: number | undefined) =>
  most !== undefined && visit > most - 2;

/** `412k in, 38k out`; nothing where no turn reported its tokens. */
function tokensOf({ cost }: VisitData): string | undefined {
  return usageText(cost.inputTokens, cost.outputTokens)?.replace(" / ", ", ");
}

/** How long a person was waited for, and what they could choose. */
function answerFacts(
  gate: AnsweredGateData | undefined,
  asked: Asked | undefined,
): FactRow[] {
  if (gate?.answeredAt === undefined) return [];
  return [
    {
      label: "Waited",
      value: durationText(between(gate.openedAt, gate.answeredAt)),
    },
    ...(asked === undefined || asked.choices.length === 0
      ? []
      : [{ label: "Choices", value: asked.choices.map(stageName).join(", ") }]),
  ];
}

/** Which attempt it was, of how many: a command and a person's answer have none. */
function attemptFact(
  visit: VisitData,
  depth: SideProps["depth"],
  most: number | undefined,
): FactRow[] {
  const tried = visit.attempts?.length ?? 0;
  if (tried === 0 || !workedIn(visit, depth)) return [];
  const value = most === undefined ? `${tried}` : `${tried} of ${most}`;
  return [{ label: "Attempt", value }];
}

function factsOf(props: SideProps, visit: VisitData): FactRow[] {
  const { task, blueprint, depth } = props;
  const stage = blueprint?.stages.find(({ name }) => name === visit.stage);
  const ended = visit.endedAt ?? task.finishedAt;
  const most = depth?.maxVisits ?? stage?.maxVisits;
  const turns = depth?.turns.length ?? visit.turns;
  const tokens = tokensOf(visit);
  return [
    ...(turns === 0
      ? []
      : [{ label: "Turns", value: turns.toLocaleString("en-US") }]),
    ...(tokens === undefined ? [] : [{ label: "Tokens", value: tokens }]),
    ...answerFacts(props.gate, props.asked),
    {
      label: "Visit",
      value:
        most === undefined ? `${visit.visit}` : `${visit.visit} of ${most}`,
    },
    ...attemptFact(visit, depth, stage && attemptsAllowed(stage.maxAttempts)),
    { label: "Started", value: clockText(visit.startedAt) },
    ...(ended === undefined
      ? []
      : [{ label: "Ended", value: clockText(ended) }]),
  ];
}

interface SideProps {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly now: string;
  /** The visit that is open: its place among the task's visits. */
  readonly n: number | undefined;
  readonly depth: VisitDepthData | null | undefined;
  /** The person's answer the visit was for. */
  readonly gate: AnsweredGateData | undefined;
  readonly asked: Asked | undefined;
}

export function VisitSide(props: SideProps) {
  const { task, n } = props;
  const visit = n === undefined ? undefined : task.stageVisits[n - 1];
  return (
    <>
      {task.stageVisits.length > 0 && (
        <VisitStages
          title="Stages"
          steps={stepsOf(task, props.now, n, props.blueprint)}
        />
      )}
      {visit !== undefined && (
        <SideCard>
          <FactRows rows={factsOf(props, visit)} />
        </SideCard>
      )}
    </>
  );
}
