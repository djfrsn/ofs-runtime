/**
 * The page of one task: its name and state, what happened to it stage by stage, under that what it
 * asks a person or the box of a message, and beside it the facts and its path through the blueprint.
 * A person acts from it (`act.tsx`, `reply.tsx`, `bug.tsx`); a session that may not is shown the
 * command to copy.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { PAUSED, queuedFor } from "../../data/doing.ts";
import { isPaused } from "../../data/under-way.ts";
import { Command } from "../../kit/command.tsx";
import { listedName } from "../../data/listed-tasks.ts";
import { itemWord } from "../../data/start.ts";
import { HeadCancel } from "./act.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Link } from "../../kit/link.tsx";
import { Record, Strip } from "../../kit/record.tsx";
import { RequestLine } from "../../kit/request-line.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { pageAddress } from "../../shell/address.ts";
import { StartRunner } from "../../shell/runner-acts.tsx";
import { useServices } from "../../shell/services.ts";
import { useWithRunner } from "../../shell/standing.ts";
import type { PageProps } from "../registry.ts";
import type { TaskCheckpointsData } from "./checkpoint-read.ts";
import { ReportBug } from "./bug.tsx";
import {
  answeredRows,
  checkpointRows,
  checkpointsQuery,
  useCheckpoints,
} from "./checkpoints.tsx";
import {
  closedGateRows,
  closedGatesQuery,
  useClosedGates,
} from "./closed-gates.tsx";
import { courseRows } from "./course.tsx";
import { criteriaRows } from "./criteria.tsx";
import { type CourseData, courseQuery, NO_COURSE } from "./depth-reads.ts";
import type { TaskSpent } from "./elapsed.ts";
import { elapsedQuery } from "./elapsed-reads.ts";
import { ElapsedTimeline } from "./elapsed-timeline.tsx";
import { useElapsedView, useSpentAtRead } from "./elapsed-view.ts";
import { type EvidenceData, evidenceQuery } from "./evidence-reads.ts";
import { factoryChangeQuery } from "./factory-changed.tsx";
import { guaranteeRows } from "./guarantees.tsx";
import {
  atRest,
  messageRows,
  type MessagesData,
  messagesQuery,
  NO_MESSAGES,
} from "./messages.ts";
import { Over } from "./over.tsx";
import { stepsAheadQuery } from "./ahead-read.ts";
import { isStarting, scopesOf } from "./path.ts";
import { useTalks } from "./place.ts";
import { PullFact } from "./pull-live.tsx";
import {
  type BlueprintData,
  blueprintQuery,
  type TaskData,
  taskQuery,
} from "./reads.ts";
import { TaskHead } from "./rename.tsx";
import { isAsking, Questions } from "./question.tsx";
import { Reply } from "./reply.tsx";
import {
  type Entry,
  entriesOf,
  observationRows,
  type Source,
  visitRowsOf,
} from "./rows.ts";
import { RoundPill, Rounds } from "./rounds.tsx";
import { currentVisitOf, useShownStages } from "./shown-stages.ts";
import { Side } from "./side.tsx";
import { foldSmall, type SmallSteps, smallStepsOf } from "./small-steps.ts";
import { SummarySlot, taskViews } from "./slots.tsx";
import { StartedChip } from "./started.tsx";
import { Markdown } from "../../markdown.tsx";
import { EndPills } from "./state.tsx";
import { LooksFinishedFirst } from "./looks-finished.tsx";
import { Timeline, useOneColumn } from "./timeline.tsx";
import { useViews } from "./views.tsx";
import { VisitPage, useVisitCrumb } from "./visit.tsx";
import { turnsOf } from "./visit-kind.ts";
import { nameOf } from "./words.ts";

/**
 * The sources of what happened: the task's own log, what its visits did beyond their one line
 * (each right after its visit, as it has the visit's time), then each plugin's observations. What
 * an answer let the task go past comes first: a stage that began in the same moment came after it.
 */
const sourcesOf = (
  course: CourseData,
  evidence: EvidenceData | null,
  messages: MessagesData,
  checkpoints: TaskCheckpointsData,
  spent: TaskSpent | undefined,
): readonly Source[] => [
  checkpointRows(checkpoints),
  visitRowsOf(spent),
  courseRows(course),
  guaranteeRows,
  criteriaRows(evidence),
  answeredRows(checkpoints),
  messageRows(messages),
  observationRows([]),
];

/** The request, as the words of the person who asked or as what an automation asked for. */
function Request({ task }: { readonly task: TaskData }) {
  const { startedBy, request } = task;
  const trigger = startedBy?.kind === "trigger" ? startedBy : undefined;
  return (
    <RequestLine
      label={
        trigger === undefined
          ? "Request"
          : `Request from the ${trigger.loop === undefined ? "automation" : "loop"}`
      }
      text={request}
      from={
        trigger && {
          name: trigger.automation,
          about: itemWord(trigger.key) ?? "found in the log",
        }
      }
    >
      <Markdown text={request} />
    </RequestLine>
  );
}

/** The steps of the task that are no row of their own, on its path and in its timeline. */
function useSmallSteps(
  task: TaskData,
  blueprint: BlueprintData | null,
  course: CourseData,
): SmallSteps {
  const closed = useClosedGates(task);
  return useMemo(
    () => smallStepsOf(task, course, closed, scopesOf(task, blueprint)),
    [task, blueprint, course, closed],
  );
}

/** What happened to the task, oldest first; its messages that are on their way are among it. */
function useEntries(props: {
  readonly task: TaskData;
  readonly small: SmallSteps;
  readonly course: CourseData;
  readonly evidence: EvidenceData | null;
  readonly messages: MessagesData;
  readonly now: string;
  readonly spent: TaskSpent | undefined;
}): readonly Entry[] {
  const { task, small, course, evidence, messages, now, spent } = props;
  const closed = useClosedGates(task);
  const checkpoints = useCheckpoints(task);
  return useMemo(
    () =>
      foldSmall(
        entriesOf(task, now, [
          ...sourcesOf(course, evidence, messages, checkpoints, spent),
          closedGateRows(closed),
        ]),
        task,
        small,
      ),
    [task, small, course, evidence, messages, now, closed, checkpoints, spent],
  );
}

/** Whether what the task's end was is said over the page (`Over`). */
const hasEndToSay = (task: TaskData): boolean =>
  task.status === "failed" ||
  task.status === "cancelled" ||
  task.finishedByHand !== undefined ||
  (task.status === "completed" && task.nothingDelivered !== undefined);

/** Nothing works on it, or will, until a runner is started. */
const lacksRunner = (task: TaskData) =>
  isPaused(task) || (task.status === "queued" && !task.runtimeAlive);

const NoRunner = ({ task }: { readonly task: TaskData }) => (
  <Strip
    {...(isPaused(task)
      ? {
          label: "Runner stopped",
          title: PAUSED.word,
          text: PAUSED.detail,
        }
      : {
          label: queuedFor(false),
          title: "Queued",
          text: queuedFor(false),
        })}
    action={<StartRunner look="primary" />}
  />
);

function Whole(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly course: CourseData;
  readonly evidence: EvidenceData | null;
  readonly messages: MessagesData;
  readonly now: string;
  /** When the answer of that time came, by this machine's clock. */
  readonly cameAt: number;
}) {
  const { task, blueprint, course, evidence, messages, now, cameAt } = props;
  const small = useSmallSteps(task, blueprint, course);
  const spent = useSpentAtRead(task);
  const entries = useEntries({ ...props, small, spent });
  const views = taskViews(task);
  const shown = useViews(task, evidence, now);
  const isTimeline = shown.value === "Timeline" && shown.inPlace === false;
  const toTimeline = () => {
    // Drawn at once, so that what is looked for in it is there.
    if (!isTimeline) flushSync(() => shown.onChange("Timeline"));
  };
  const { talks, turn } = useTalks();
  const elapsed = useElapsedView({ shown: isTimeline, show: toTimeline });
  const stages = useShownStages(
    task,
    small,
    shown.link,
    currentVisitOf(entries),
    {
      shown: isTimeline && elapsed.picked === undefined,
      show: () => {
        toTimeline();
        elapsed.leave();
      },
      talks: talks.filter((n) => turnsOf(task, n) > 0),
      endTalks: (visits) => turn(visits, false),
    },
  );
  const oneColumn = useOneColumn();
  const { delivery } = task;
  return (
    <Record
      window
      over={
        hasEndToSay(task) ? (
          <Over task={task} now={now} />
        ) : lacksRunner(task) ? (
          <NoRunner task={task} />
        ) : undefined
      }
      close={
        !isStarting(task) &&
        (task.status === "running" || task.status === "waiting_gate") &&
        (task.holds?.length ?? 0) === 0
      }
      side={
        <Side
          task={task}
          blueprint={blueprint}
          now={now}
          small={small}
          stages={stages}
          elapsed={elapsed}
        />
      }
    >
      <TaskHead
        task={task}
        back={{
          text: "Tasks",
          to: { kind: "inside", path: pageAddress(task.factory.id, "tasks") },
        }}
        marks={
          <>
            <EndPills task={task} at={{ now, cameAt }} />
            <RoundPill task={task} />
            <StartedChip task={task} />
            {/* The facts, which have it too, are out of sight then. */}
            {oneColumn && delivery !== undefined && (
              <PullFact task={task} delivery={delivery} />
            )}
          </>
        }
        act={
          <>
            <HeadCancel task={task} />
            <ReportBug task={task} />
          </>
        }
      />
      <SummarySlot views={views} />
      <Rounds task={task} now={now} />
      <Request task={task} />
      {shown.inPlace === false ? (
        <Tabs
          label="Views of the task"
          value={shown.value}
          onChange={shown.onChange}
          items={[
            {
              value: "Timeline",
              label: "Timeline",
              content:
                elapsed.picked === undefined ? (
                  <Timeline
                    task={task}
                    blueprint={blueprint}
                    entries={entries}
                    now={now}
                    stages={stages}
                    views={views}
                    spent={spent}
                  />
                ) : (
                  <ElapsedTimeline
                    task={task}
                    now={now}
                    view={elapsed}
                    picked={elapsed.picked}
                  />
                ),
            },
            ...shown.more,
          ]}
        />
      ) : (
        shown.inPlace
      )}
      <Reply
        task={task}
        messages={messages}
        entries={entries}
        now={now}
        question={
          isAsking(task) ? (
            <Questions
              task={task}
              blueprint={blueprint}
              course={course}
              evidence={evidence}
              now={now}
            />
          ) : undefined
        }
      />
    </Record>
  );
}

/** After the factory in the top bar: the way back to the tasks, and the name of this one. */
function useCrumbs(props: PageProps) {
  const { factory, task: id = "" } = props;
  const { ask } = useServices();
  const { data } = useQuery(taskQuery(ask, factory, id));
  const client = useQueryClient();
  // Until the record is here, by the name of the list it was opened from.
  const name =
    data?.task === undefined
      ? (listedName(client, id) ?? id)
      : nameOf(data.task);
  // A visit in depth is one step further, and the task's name is then the way back to the task.
  const visit = useVisitCrumb(props, data?.task ?? undefined);
  return [
    { label: "Tasks", to: pageAddress(factory, "tasks") },
    ...(visit === undefined
      ? [{ label: name }]
      : [
          { label: name, to: visit.back },
          { label: visit.label, known: visit.known },
        ]),
  ];
}

export { useCrumbs as crumbs };

/**
 * What the page reads before it is drawn: all of them, so that it is drawn once and nothing of it
 * moves when the last arrives. The course and the evidence of a task that is there are always
 * answered: a server without them is read as saying none.
 */
function useReads(factory: string, id: string) {
  const { ask } = useServices();
  const task = useQuery(taskQuery(ask, factory, id));
  const map = useQuery(blueprintQuery(ask, factory));
  const course = useQuery(courseQuery(ask, factory, id));
  const evidence = useQuery(evidenceQuery(ask, factory, id));
  // These never fail: a server without the route is one that names none.
  const closed = useQuery(closedGatesQuery(ask, factory, id));
  const checkpoints = useQuery(checkpointsQuery(ask, factory, id));
  const messages = useQuery(messagesQuery(ask, factory, id));
  const ahead = useQuery(stepsAheadQuery(ask, factory, id));
  const elapsed = useQuery(elapsedQuery(ask, factory, id));
  const changed = useQuery(
    factoryChangeQuery(ask, id, task.data?.task ?? undefined),
  );
  const late = [
    course,
    evidence,
    closed,
    checkpoints,
    messages,
    ahead,
    elapsed,
  ].some((read) => read.data === undefined && !read.isError);
  // Asked only of a task on older files than the factory has now. Files that change while the page
  // is open are compared under it: what a person opened there stays.
  const [drawn, setDrawn] = useState<string>();
  const comparing = changed.isLoading && drawn !== id;
  const waiting =
    task.data === undefined ||
    map.data === undefined ||
    (task.data !== null && (late || comparing));
  if (!waiting && drawn !== id) setDrawn(id);
  return { task, map, course, evidence, messages, waiting };
}

/** The task with its runner as it is now, on its own page or on that of one of its visits. */
function Found({
  place,
  ...reads
}: Parameters<typeof Whole>[0] & { readonly place: PageProps }) {
  const { blueprint, now } = reads;
  const task = useWithRunner(reads.task, now);
  const paused = isPaused(task);
  const beganAt = task.turnInProgress?.startedAt;
  const messages = useMemo(
    () => (paused ? atRest(reads.messages, beganAt) : reads.messages),
    [paused, beganAt, reads.messages],
  );
  return (
    <VisitPage place={place} task={task} blueprint={blueprint} now={now}>
      <LooksFinishedFirst task={task}>
        {/* What a person opened or wrote is of its task: the page of another starts without it. */}
        <Whole {...reads} key={task.id} task={task} messages={messages} />
      </LooksFinishedFirst>
    </VisitPage>
  );
}

export function Page(props: PageProps) {
  const { factory, task: id = "" } = props;
  const { task, map, course, evidence, messages, waiting } = useReads(
    factory,
    id,
  );
  if (waiting) {
    if (task.isError)
      return (
        <Unavailable
          what="The server's answer about this task cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
          action={<Command command="ofs ui" />}
        />
      );
    return (
      <Content state={{ kind: "loading", label: "Loading the task" }}>
        {null}
      </Content>
    );
  }
  if (task.data === null || task.data === undefined)
    return (
      <Empty
        what={`There is no task ${id}.`}
        next="It may be of another factory, or the address has a mistake in it."
        action={
          <Link
            text="Open the tasks"
            to={{ kind: "inside", path: pageAddress(factory, "tasks") }}
          />
        }
      />
    );
  return (
    <Content
      state={
        task.isError
          ? { kind: "stale", lastGood: new Date(task.dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Found
        place={props}
        task={task.data.task}
        blueprint={map.data ?? null}
        course={course.data ?? NO_COURSE}
        evidence={evidence.data ?? null}
        messages={messages.data ?? NO_MESSAGES}
        now={task.data.now}
        cameAt={task.dataUpdatedAt}
      />
    </Content>
  );
}
