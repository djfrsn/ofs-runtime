/** Beside a visit in depth: the visits of the task in their order, and the facts about this one. */
import { modelName } from "../../kit/model-name.ts";
import {
  FactCode,
  FactNote,
  type FactRow,
  FactRows,
  SideCard,
} from "../../kit/record.tsx";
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
  attemptsAllowed,
  type BlueprintData,
  type TaskData,
  type VisitData,
} from "./reads.ts";
import { visitRows } from "./rows.ts";
import { stageLook } from "./stage-look.ts";
import { between, costText, durationText } from "./words.ts";

const END = {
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

/**
 * Whether an agent did the work of the visit: a step without one has no cost, not an unknown one.
 * The turn that picks the way on after a command is not the step's own, as its cost is not.
 */
const ranAgent = (visit: VisitData, depth: VisitDepthData | null | undefined) =>
  visit.turns > 0 || (depth?.turns ?? []).some(({ kind }) => kind === "stage");

/** What the visit cost, where an agent worked in it or a cost was told. */
function costFacts(
  visit: VisitData,
  depth: VisitDepthData | null | undefined,
): FactRow[] {
  const cost = costText(visit.cost);
  const tokens = usageText(visit.cost.inputTokens, visit.cost.outputTokens);
  return [
    ...(cost === undefined && !ranAgent(visit, depth)
      ? []
      : [{ label: "Cost", value: cost ?? <FactNote text="not reported" /> }]),
    ...(tokens === undefined ? [] : [{ label: "Tokens", value: tokens }]),
  ];
}

function factsOf(
  task: TaskData,
  visit: VisitData,
  blueprint: BlueprintData | null,
  depth: VisitDepthData | null | undefined,
): FactRow[] {
  const stage = blueprint?.stages.find(({ name }) => name === visit.stage);
  const on = [visit.adapter, visit.model && modelName(visit.model)]
    .filter(Boolean)
    .join(" · ");
  const ended = visit.endedAt ?? task.finishedAt;
  const tried = visit.attempts?.length;
  const most = depth?.maxVisits ?? stage?.maxVisits;
  return [
    ...(visit.worker === undefined
      ? []
      : [{ label: "Worker", value: <FactCode text={visit.worker} /> }]),
    ...(on === "" ? [] : [{ label: "Runs on", value: on }]),
    // Whether the visit shared a conversation with the ones before it is not served.
    { label: "Session", value: <FactNote text="Not built yet" /> },
    ...(nearLimit(visit.visit, most)
      ? [{ label: "Visit", value: `${visit.visit} of ${most}` }]
      : []),
    ...(tried === undefined
      ? []
      : [
          {
            label: "Attempt",
            value:
              stage === undefined
                ? `${tried}`
                : `${tried} of ${attemptsAllowed(stage.maxAttempts)}`,
          },
        ]),
    { label: "Started", value: clockText(visit.startedAt) },
    ...(ended === undefined
      ? []
      : [
          {
            label: "Ended",
            value: `${clockText(ended)} · ${durationText(between(visit.startedAt, ended))}`,
          },
        ]),
    ...costFacts(visit, depth),
  ];
}

export function VisitSide(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly now: string;
  /** The visit that is open: its place among the task's visits. */
  readonly n: number | undefined;
  readonly depth: VisitDepthData | null | undefined;
}) {
  const { task, n } = props;
  const visit = n === undefined ? undefined : task.stageVisits[n - 1];
  return (
    <>
      {task.stageVisits.length > 0 && (
        <VisitStages
          title="Stages in this task"
          steps={stepsOf(task, props.now, n, props.blueprint)}
        />
      )}
      {visit !== undefined && (
        <SideCard>
          <FactRows rows={factsOf(task, visit, props.blueprint, props.depth)} />
        </SideCard>
      )}
    </>
  );
}

/** What the visit took, for the line under its name. */
export function tookFacts(
  task: TaskData,
  visit: VisitData,
  now: string,
  running: boolean,
): string[] {
  const on = [visit.adapter, visit.model && modelName(visit.model)]
    .filter(Boolean)
    .join(" · ");
  const ended = visit.endedAt ?? task.finishedAt ?? (running ? now : undefined);
  return [
    on === "" ? undefined : `on ${on}`,
    ended === undefined
      ? undefined
      : durationText(between(visit.startedAt, ended)),
    costText(visit.cost),
    usageText(visit.cost.inputTokens, visit.cost.outputTokens)?.concat(
      " tokens",
    ),
  ].filter((fact) => fact !== undefined);
}
