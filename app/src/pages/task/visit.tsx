/**
 * One visit of a stage in depth, in place of the task's page: `?stage=<n>`, or the address of one
 * event, which opens the visit the event is of with the event in view. Every kind of stage has this
 * page: its name and state, what it came to, the conversation where an agent worked, and then what
 * only its kind has (`visit-kind.ts`), each row of it closed.
 */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { PAUSED } from "../../data/doing.ts";
import { Content, Empty } from "../../kit/data-state.tsx";
import { Link } from "../../kit/link.tsx";
import { Record } from "../../kit/record.tsx";
import type { StageEnd } from "../../kit/stage-list.tsx";
import { spentText } from "../../kit/format.ts";
import { stageName } from "../../kit/stage-words.ts";
import { VisitCard, VisitNote } from "../../kit/visit-card.tsx";
import { VisitHead, VisitMain } from "../../kit/visit-head.tsx";
import { useServices } from "../../shell/services.ts";
import type { Crumb, PageProps } from "../registry.ts";
import { type Named, VisitActivity } from "./activity.tsx";
import {
  courseQuery,
  type CourseVisitData,
  NO_COURSE,
  type VisitDepthData,
  visitOfQuery,
  visitQuery,
} from "./depth-reads.ts";
import { readTaskPlace, taskPlaceAddress, useTaskPlace } from "./place.ts";
import type { TaskSpent } from "./elapsed.ts";
import { useSpentAtRead } from "./elapsed-view.ts";
import type { AnsweredGateData, BlueprintData, TaskData } from "./reads.ts";
import { visitRowsOf } from "./rows.ts";
import { stageLook } from "./stage-look.ts";
import { useVisitFiles } from "./visit-data.ts";
import {
  answersIn,
  answerWords,
  kindOf,
  madeChange,
  ranAgent,
  type StageKind,
} from "./visit-kind.ts";
import { AnswerOwn, type Asked, Left, useAsked } from "./visit-left.tsx";
import { CommandOwn, DeliveryOwn, ReviewOwn } from "./visit-own.tsx";
import {
  ReviewedAt,
  VisitChecks,
  VisitFiles,
  VisitMore,
} from "./visit-parts.tsx";
import { eventThereQuery } from "./visit-reads.ts";
import { END, visitEnds, VisitSide } from "./visit-side.tsx";
import { VisitSummary } from "./visit-summary.tsx";
import { VisitTalk } from "./visit-talk.tsx";
import { nameOf } from "./words.ts";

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

const backTo = (task: TaskData) => ({
  text: nameOf(task),
  to: taskPlaceAddress(task.factory.id, task.id),
});

/**
 * How the visit stands, in the words and with the time of its row in the timeline. A stage that was for a person's
 * answer and has ended well says the answer, and whose it is.
 */
function stateOf(
  { task, now }: Props,
  n: number,
  end: StageEnd,
  answer: AnsweredGateData | undefined,
  spent: TaskSpent | undefined,
): string {
  if (answer !== undefined && end === "done") return answerWords(answer);
  const row = visitRowsOf(spent)(task, now)[n - 1]?.entries.find(
    (entry) => entry.kind === "stage",
  );
  if (row?.counts !== true) return row?.words ?? "";
  const seconds = spent?.visits.find((visit) => visit.n === n)?.seconds ?? 0;
  return `${row.words} · ${spentText(seconds)}`;
}

/** The parts that only a kind of stage has, or that a gate in any of them adds. */
function Own(props: {
  readonly task: TaskData;
  readonly n: number;
  readonly kind: StageKind;
  readonly course: readonly CourseVisitData[];
  readonly depth: VisitDepthData;
  readonly files: ReturnType<typeof useVisitFiles>;
  readonly answered: readonly AnsweredGateData[];
  readonly askedOf: (id: string) => Asked | undefined;
}) {
  const { task, n, kind, course, depth, answered } = props;
  const own = course.find((one) => one.n === n);
  return (
    <>
      {kind === "agent" &&
        (madeChange(depth) ? (
          <VisitFiles
            task={task}
            n={n}
            files={props.files}
            commits={depth.commits}
          />
        ) : (
          <Left task={task} n={n} />
        ))}
      {kind === "review" && own?.review !== undefined && (
        <ReviewOwn task={task} n={n} review={own.review} />
      )}
      {kind === "delivery" && own?.delivery !== undefined && (
        <DeliveryOwn
          task={task}
          n={n}
          delivery={own.delivery}
          course={course}
        />
      )}
      {kind === "command" && own?.command !== undefined && (
        <CommandOwn task={task} command={own.command} />
      )}
      {/* The page of a person's answer is about the last one, which its summary says. */}
      {(kind === "answer" ? answered.slice(-1) : answered).map((gate) => (
        <AnswerOwn
          key={gate.id}
          task={task}
          gate={gate}
          asked={props.askedOf(gate.id)}
          course={course}
          said={kind === "answer"}
        />
      ))}
    </>
  );
}

/** The events of the task that are of no visit. */
const BeforeStages = (props: Props & { readonly named: Named | undefined }) => (
  <Record
    side={
      <VisitSide
        {...props}
        n={undefined}
        depth={undefined}
        gate={undefined}
        asked={undefined}
      />
    }
  >
    <VisitMain>
      <VisitHead
        back={backTo(props.task)}
        name="Before the first stage"
        state="The events of the task before any stage began"
        end="none"
      />
      <VisitActivity
        factory={props.task.factory.id}
        task={props.task}
        n={undefined}
        stage={undefined}
        named={props.named}
        now={props.now}
      />
    </VisitMain>
  </Record>
);

type VisitProps = Props & {
  readonly n: number;
  readonly named?: Named | undefined;
};

/** What is read of a visit, and what kind of stage that makes it. */
function useVisit({ task, n }: VisitProps) {
  const { ask } = useServices();
  const factory = task.factory.id;
  const visit = task.stageVisits[n - 1];
  const there = visit !== undefined;
  const { data: depth } = useQuery({
    ...visitQuery(ask, factory, task.id, n),
    enabled: there,
  });
  const read = useQuery({
    ...courseQuery(ask, factory, task.id),
    enabled: there,
  });
  // A course that cannot be read leaves the page of an agent's work, and not none.
  const course = read.isError ? NO_COURSE.visits : read.data?.visits;
  const own = course?.find((one) => one.n === n);
  const answered = answersIn(task, n);
  const kind =
    visit === undefined ? "agent" : kindOf(visit, own, depth, answered);
  const files = useVisitFiles(task, n, kind === "agent" && madeChange(depth));
  const askedOf = useAsked(task, n, answered);
  return { depth, course, own, kind, answered, files, askedOf };
}

const OLD =
  "Not available: this server does not give a visit in depth. Its checks, requests, commits and turns are in the task's log.";

/** What the visit has under its summary. Nothing while it is being read. */
function Rows(
  props: VisitProps & {
    readonly stage: string;
    readonly live: boolean;
    readonly read: ReturnType<typeof useVisit>;
  },
) {
  const { task, n, now, named, stage, live, read } = props;
  const { depth, course, kind } = read;
  if (course === undefined) return null;
  // No page of its own is drawn for a stage that waits: its activity is what it had, and has.
  if (kind === "wait")
    return (
      <VisitActivity
        factory={task.factory.id}
        task={task}
        n={n}
        stage={stage}
        named={named}
        now={now}
      />
    );
  if (depth === undefined) return null;
  if (depth === null)
    return (
      <>
        <VisitCard label="What the visit did">
          <VisitNote text={OLD} />
        </VisitCard>
        <VisitMore {...props} named={named} depth={null} />
      </>
    );
  return (
    <>
      {ranAgent(depth) && (
        <VisitTalk
          task={task}
          n={n}
          stage={stage}
          turns={depth.turns.length}
          live={live}
          now={now}
        />
      )}
      <Own {...read} task={task} n={n} course={course} depth={depth} />
      <VisitChecks task={task} checks={depth.checks} />
      <ReviewedAt task={task} by={depth.reviewedBy} course={course} />
      <VisitMore
        task={task}
        n={n}
        stage={stage}
        depth={depth}
        named={named}
        live={live}
        now={now}
      />
    </>
  );
}

/** The page of one visit. */
function Visit(props: VisitProps) {
  const { task, blueprint, now, n } = props;
  const visit = task.stageVisits[n - 1];
  const read = useVisit(props);
  const spent = useSpentAtRead(task);
  if (visit === undefined)
    return (
      <Empty
        what={`This task has no visit ${n}.`}
        next={`It has ${task.stageVisits.length.toLocaleString("en-US")} so far.`}
        action={<BackToTask task={task} />}
      />
    );
  const end = visitEnds(task, now)[n - 1] ?? "idle";
  const { depth, own, kind, answered, askedOf, files, course } = read;
  const answer = kind === "answer" ? answered.at(-1) : undefined;
  const asked = answer && askedOf(answer.id);
  return (
    <Record
      side={
        <VisitSide
          task={task}
          blueprint={blueprint}
          now={now}
          n={n}
          depth={depth}
          gate={answer}
          asked={asked}
        />
      }
    >
      {/* Another visit begins with its own rows closed. */}
      <VisitMain key={n}>
        <VisitHead
          back={backTo(task)}
          name={visit.stage}
          look={stageLook(visit.stage)}
          state={stateOf(props, n, end, answer, spent)}
          detail={end === "paused" ? PAUSED.detail : undefined}
          end={END[end]}
        />
        {/* Until its course is read, what kind of stage it is of is not known. */}
        {course !== undefined && kind !== "wait" && (
          <VisitSummary
            task={task}
            now={now}
            n={n}
            end={end}
            kind={kind}
            course={own}
            depth={depth}
            files={files}
            gate={answer}
            asked={asked}
          />
        )}
        <Rows {...props} stage={visit.stage} live={end === "run"} read={read} />
      </VisitMain>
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
  const { n, kind, call } = of.data;
  const named = { id: event, kind, call };
  return n === null ? (
    <BeforeStages {...props} named={named} />
  ) : (
    <Visit {...props} n={n} named={named} />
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
