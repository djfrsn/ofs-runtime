/**
 * One visit of a stage in depth, in place of the task's page: `?stage=<n>`, or the address of one
 * event, which opens the visit the event is of with the event in view.
 */
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { PAUSED } from "../../data/doing.ts";
import { Content, Empty } from "../../kit/data-state.tsx";
import { Link } from "../../kit/link.tsx";
import { StatusPill } from "../../kit/pill.tsx";
import { Record } from "../../kit/record.tsx";
import type { StageEnd } from "../../kit/stage-list.tsx";
import type { State } from "../../kit/state-mark.tsx";
import { VisitCard, VisitNote } from "../../kit/visit-card.tsx";
import { VisitHead, VisitMain } from "../../kit/visit-head.tsx";
import { useServices } from "../../shell/services.ts";
import type { Crumb, PageProps } from "../registry.ts";
import { type Named, VisitActivity } from "./activity.tsx";
import {
  type VisitDepthData,
  visitOfQuery,
  visitQuery,
} from "./depth-reads.ts";
import { readTaskPlace, taskPlaceAddress, useTaskPlace } from "./place.ts";
import type { BlueprintData, TaskData } from "./reads.ts";
import { stageLook } from "./stage-look.ts";
import { VisitDid } from "./visit-parts.tsx";
import { eventThereQuery } from "./visit-reads.ts";
import { nearLimit, tookFacts, visitEnds, VisitSide } from "./visit-side.tsx";
import { nameOf } from "./words.ts";
import { stageName } from "../../kit/stage-words.ts";

/** The step of a visit in the top bar, and the way back to its task; none on the task's own page. */
export function useVisitCrumb(
  props: PageProps,
  task: TaskData | undefined,
): (Crumb & { readonly back: string }) | undefined {
  const { factory, task: id = "" } = props;
  // Read as a hook reads: at every drawing, whatever it says.
  const [place] = useTaskPlace(factory, id);
  if (place.stage === undefined && props.event === undefined) return undefined;
  const visit =
    place.stage === undefined ? undefined : task?.stageVisits[place.stage - 1];
  return {
    label:
      visit === undefined
        ? props.event === undefined
          ? "Stage"
          : "Event"
        : stageName(visit.stage),
    known: visit?.stage,
    back: taskPlaceAddress(factory, id),
  };
}

const PILL: Readonly<Record<StageEnd, readonly [State, string] | undefined>> = {
  done: ["ok", "Completed"],
  fail: ["fail", "Failed"],
  run: ["run", "Running"],
  paused: ["warn", PAUSED.word],
  wait: ["warn", "Waiting on you"],
  held: ["held", "Held"],
  stopped: ["held", "Stopped"],
  idle: undefined,
};

interface Props {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly now: string;
}

const BackToTask = ({ task }: { readonly task: TaskData }) => (
  <Link
    text="Open the task"
    to={{
      kind: "inside",
      path: taskPlaceAddress(task.factory.id, task.id),
    }}
  />
);

type Depth = VisitDepthData | null | undefined;

/** The head of a visit: its stage, how it ended, which visit it is near the limit, what it took. */
function HeadOfVisit(
  props: Props & {
    readonly visit: TaskData["stageVisits"][number];
    readonly depth: Depth;
    readonly end: StageEnd;
  },
) {
  const { task, blueprint, now, visit, depth, end } = props;
  const pill = PILL[end];
  const stage = blueprint?.stages.find(({ name }) => name === visit.stage);
  const most = depth?.maxVisits ?? stage?.maxVisits;
  return (
    <VisitHead
      back={{
        text: nameOf(task),
        to: taskPlaceAddress(task.factory.id, task.id),
      }}
      name={visit.stage}
      look={stageLook(visit.stage)}
      state={
        pill !== undefined && (
          <StatusPill
            state={pill[0]}
            word={pill[1]}
            detail={end === "paused" ? PAUSED.detail : undefined}
            mark="dot"
            live={end === "run"}
          />
        )
      }
      of={
        nearLimit(visit.visit, most)
          ? `visit ${visit.visit} of ${most}`
          : undefined
      }
      summary={
        visit.attempts?.findLast(({ summary }) => summary !== undefined)
          ?.summary
      }
      worker={visit.worker}
      facts={tookFacts(task, visit, now, end === "run")}
    />
  );
}

/** The head over the events of a task that are of no visit. */
const HeadOfNone = ({ task }: { readonly task: TaskData }) => (
  <VisitHead
    back={{
      text: nameOf(task),
      to: taskPlaceAddress(task.factory.id, task.id),
    }}
    name="Before the first stage"
    look={undefined}
    state={false}
    of="no visit"
    summary={undefined}
    worker={undefined}
    facts={["The events of the task before any stage began"]}
  />
);

/** What the visit did, or that this server does not say. Nothing while it is being read. */
function Did(props: {
  readonly factory: string;
  readonly task: string;
  readonly depth: Depth;
  readonly paused: boolean;
}) {
  if (props.depth === undefined) return null;
  if (props.depth === null)
    return (
      <VisitCard label="What the visit did">
        <VisitNote text="Not available: this server does not give a visit in depth. Its checks, requests, commits and turns are in the task's log." />
      </VisitCard>
    );
  return (
    <VisitDid
      factory={props.factory}
      task={props.task}
      depth={props.depth}
      paused={props.paused}
    />
  );
}

/** The page of one visit; without `n`, of the events of the task that are of no visit. */
function Visit(
  props: Props & {
    readonly n: number | undefined;
    readonly named?: Named | undefined;
  },
) {
  const { task, blueprint, now, n } = props;
  const { ask } = useServices();
  const factory = task.factory.id;
  const visit = n === undefined ? undefined : task.stageVisits[n - 1];
  const read = useQuery({
    ...visitQuery(ask, factory, task.id, n ?? 0),
    enabled: visit !== undefined,
  });
  const end =
    n === undefined ? "idle" : (visitEnds(task, now)[n - 1] ?? "idle");
  // What is going on comes first while the stage runs, and what it came to once it has ended. As
  // the page was opened: nothing changes places under a person who watches it end.
  const [activityFirst] = useState(end === "run" || end === "paused");
  if (n !== undefined && visit === undefined)
    return (
      <Empty
        what={`This task has no visit ${n}.`}
        next={`It has ${task.stageVisits.length.toLocaleString("en-US")} so far.`}
        action={<BackToTask task={task} />}
      />
    );
  const depth = visit === undefined ? undefined : read.data;
  const activity = (
    <VisitActivity
      key={n ?? "none"}
      factory={factory}
      task={task}
      n={n}
      stage={visit?.stage}
      named={props.named}
      now={now}
    />
  );
  return (
    <Record
      side={
        <VisitSide
          task={task}
          blueprint={blueprint}
          now={now}
          n={n}
          depth={depth}
        />
      }
    >
      {visit === undefined ? (
        <VisitMain>
          <HeadOfNone task={task} />
          {activity}
        </VisitMain>
      ) : (
        <VisitMain>
          <HeadOfVisit
            task={task}
            blueprint={blueprint}
            now={now}
            visit={visit}
            depth={depth}
            end={end}
          />
          {activityFirst && activity}
          <Did
            factory={factory}
            task={task.id}
            depth={depth}
            paused={end === "paused"}
          />
          {!activityFirst && depth !== undefined && activity}
        </VisitMain>
      )}
    </Record>
  );
}

/** The address of one event: the visit it is of, with its row in view. */
function EventPlace(props: Props & { readonly event: string }) {
  const { task, event } = props;
  const { ask } = useServices();
  const of = useQuery(visitOfQuery(ask, task.id, event));
  const there = useQuery({
    ...eventThereQuery(ask, task.id, event),
    enabled: of.data === null,
  });
  if (of.data === undefined && !of.isError)
    return (
      <Content state={{ kind: "loading", label: "Loading the event" }}>
        {null}
      </Content>
    );
  if (of.data === null && there.data === undefined && !there.isError)
    return (
      <Content state={{ kind: "loading", label: "Loading the event" }}>
        {null}
      </Content>
    );
  if (of.data === null || of.data === undefined)
    return there.data === true ? (
      <Empty
        what="This server cannot say which stage the event is of."
        next="The event is in the task's log. Open the task to see what happened."
        action={<BackToTask task={task} />}
      />
    ) : (
      <Empty
        what={`This task has no event ${event}.`}
        next="The address may have a mistake in it, or the event is of another task."
        action={<BackToTask task={task} />}
      />
    );
  return (
    <Visit
      {...props}
      n={of.data.n ?? undefined}
      named={{ id: event, kind: of.data.kind, call: of.data.call }}
    />
  );
}

/** The visit that is open, or the task's own page (`children`) when none is. */
export function VisitPage(props: {
  readonly place: PageProps;
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly now: string;
  readonly children: ReactNode;
}) {
  const { task, blueprint, now } = props;
  const [place] = useTaskPlace(task.factory.id, task.id);
  if (props.place.event !== undefined)
    return (
      <EventPlace
        task={task}
        blueprint={blueprint}
        now={now}
        event={props.place.event}
      />
    );
  if (place.stage === undefined) return props.children;
  return (
    <Visit
      key={place.stage}
      task={task}
      blueprint={blueprint}
      now={now}
      n={place.stage}
    />
  );
}

export { readTaskPlace };
