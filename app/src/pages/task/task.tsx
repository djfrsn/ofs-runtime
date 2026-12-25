/**
 * The page of one task: what stops it, its name and state, what happened to it stage by stage with
 * its gates in their places, and beside that the facts about it and its path through the blueprint.
 * A person acts from it (`act.tsx`, `reply.tsx`); a session that may not is shown the command to
 * copy, and what the control room cannot do yet is drawn where it will be, switched off.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { flushSync } from "react-dom";
import { Command } from "../../kit/command.tsx";
import { listedName } from "../../data/listed-tasks.ts";
import { itemWord } from "../../data/start.ts";
import { HeadCancel } from "./act.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Link } from "../../kit/link.tsx";
import {
  NothingYet,
  Record,
  RecordBody,
  RequestBubble,
  RequestCard,
  SideCard,
  Strip,
} from "../../kit/record.tsx";
import { StageList, StagePlace, StageStrip } from "../../kit/stage-list.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { pageAddress } from "../../shell/address.ts";
import { StartRunner } from "../../shell/runner-acts.tsx";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import type { TaskCheckpointsData } from "./checkpoint-read.ts";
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
import { type EvidenceData, evidenceQuery } from "./evidence-reads.ts";
import { guaranteeRows } from "./guarantees.tsx";
import {
  messageRows,
  type MessagesData,
  messagesQuery,
  NO_MESSAGES,
  isOnItsWay,
} from "./messages.ts";
import { Over } from "./over.tsx";
import { stepsAheadQuery } from "./ahead-read.ts";
import { isStarting, scopesOf } from "./path.ts";
import {
  type BlueprintData,
  blueprintQuery,
  type TaskData,
  taskQuery,
} from "./reads.ts";
import { TaskHead } from "./rename.tsx";
import { Reply } from "./reply.tsx";
import { Row } from "./row.tsx";
import {
  type Entry,
  entriesOf,
  observationRows,
  type Source,
  tookWords,
  visitRows,
} from "./rows.ts";
import {
  type ShownStages,
  useShownStages,
  visitPlaceId,
} from "./shown-stages.ts";
import { Side } from "./side.tsx";
import {
  foldSmall,
  type SmallSteps,
  smallStepsOf,
  visitOf,
} from "./small-steps.ts";
import { DetailSlot, SummarySlot, taskViews } from "./slots.tsx";
import { StartedChip, startedWords } from "./started.tsx";
import { Starting } from "./starting.tsx";
import { Markdown } from "../../markdown.tsx";
import { EndPills } from "./state.tsx";
import { LooksFinishedFirst } from "./looks-finished.tsx";
import { useViews } from "./views.tsx";
import { VisitPage, useVisitCrumb } from "./visit.tsx";
import { durationText, nameOf } from "./words.ts";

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
): readonly Source[] => [
  checkpointRows(checkpoints),
  visitRows,
  courseRows(course),
  guaranteeRows,
  criteriaRows(evidence),
  answeredRows(checkpoints),
  messageRows(messages),
  observationRows([]),
];

/** The request, as the words of the person who asked or as what an automation asked for. */
function Request({ task }: { readonly task: TaskData }) {
  const { startedBy } = task;
  if (task.status === "queued" && startedBy?.kind === "trigger") {
    const { automation, key, loop } = startedBy;
    return (
      <RequestCard
        from={`Request from the ${loop === undefined ? "automation" : "loop"}`}
        name={automation}
        about={itemWord(key) ?? "found in the log"}
        text={task.request}
      />
    );
  }
  return (
    <RequestBubble label="The request">
      <Markdown text={task.request} />
    </RequestBubble>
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
}): readonly Entry[] {
  const { task, small, course, evidence, messages, now } = props;
  const closed = useClosedGates(task);
  const checkpoints = useCheckpoints(task);
  return useMemo(
    () =>
      foldSmall(
        entriesOf(task, now, [
          ...sourcesOf(course, evidence, messages, checkpoints),
          closedGateRows(closed),
        ]),
        task,
        small,
      ),
    [task, small, course, evidence, messages, now, closed, checkpoints],
  );
}

/** One row; of a visit that was opened from the path it is open, and its first says where it is. */
function Listed(props: {
  readonly entry: Entry;
  readonly task: TaskData;
  readonly now: string;
  readonly entries: readonly Entry[];
  readonly stages: ShownStages;
}) {
  const { entry, task, now, entries, stages } = props;
  const n = visitOf(entry);
  const newest = entry === entries.at(-1);
  if (n === undefined || !stages.isOpen(n))
    return <Row entry={entry} task={task} now={now} newest={newest} />;
  const stage = task.stageVisits[n - 1]?.stage ?? "";
  const isFirst = entries.find((one) => visitOf(one) === n) === entry;
  return (
    <>
      {isFirst && <StagePlace id={visitPlaceId(n)} />}
      <Row
        // What is in it opens with it, whatever was closed in it before.
        key="open"
        entry={entry}
        task={task}
        now={now}
        newest={newest}
        onClose={() => stages.close(n, `path/${stage}`)}
      />
    </>
  );
}

function Happened(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly entries: readonly Entry[];
  readonly now: string;
  readonly stages: ShownStages;
}) {
  const { task, blueprint, entries, now, stages } = props;
  const starting = isStarting(task);
  if (task.status === "queued" && entries.length === 0)
    return (
      <NothingYet
        title="Nothing has run yet"
        text={
          task.runtimeAlive
            ? "This task waits for a free slot of the runner. Its first stage starts then."
            : "This task waits for a runner. Its first stage starts when one is back."
        }
      />
    );
  return (
    <StageList label="What happened, stage by stage">
      {starting && <Starting task={task} blueprint={blueprint} />}
      {entries
        .filter(
          (entry) => !isOnItsWay(entry) && !stages.isOff(visitOf(entry) ?? 0),
        )
        .map((entry) => (
          <Listed
            key={entry.id}
            entry={entry}
            task={task}
            now={now}
            entries={entries}
            stages={stages}
          />
        ))}
    </StageList>
  );
}

/** Whether what the task's end was is said over the page (`Over`). */
const hasEndToSay = (task: TaskData): boolean =>
  task.status === "failed" ||
  task.status === "cancelled" ||
  task.finishedByHand !== undefined ||
  (task.status === "completed" && task.nothingDelivered !== undefined);

function Whole(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly course: CourseData;
  readonly evidence: EvidenceData | null;
  readonly messages: MessagesData;
  readonly now: string;
}) {
  const { task, blueprint, course, evidence, messages, now } = props;
  const small = useSmallSteps(task, blueprint, course);
  const entries = useEntries({ ...props, small });
  const views = taskViews(task);
  const shown = useViews(task, evidence, now);
  const isTimeline = shown.value === "Timeline" && shown.inPlace === undefined;
  const toTimeline = () => {
    // Drawn at once, so that what is looked for in it is there.
    if (!isTimeline) flushSync(() => shown.onChange("Timeline"));
  };
  const stages = useShownStages(task, { shown: isTimeline, show: toTimeline });
  const queued = task.status === "queued";
  return (
    <>
      {queued && !task.runtimeAlive && (
        <Strip
          label="The runner is offline"
          title="The local runner is offline."
          text="Queued tasks start as soon as it is back."
          action={<StartRunner look="primary" />}
        />
      )}
      <Record
        over={
          hasEndToSay(task) ? (
            <Over task={task} blueprint={blueprint} now={now} />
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
          />
        }
      >
        <TaskHead
          // What is written in its name is of its task: the page of another one starts without it.
          key={task.id}
          task={task}
          back={{
            text: "Tasks",
            to: { kind: "inside", path: pageAddress(task.factory.id, "tasks") },
          }}
          marks={
            <>
              <EndPills task={task} commit />
              <StartedChip task={task} />
            </>
          }
          facts={startedWords(task, now)}
          act={<HeadCancel task={task} />}
        />
        <SummarySlot views={views} />
        {shown.inPlace === undefined ? (
          <Tabs
            label="Views of the task"
            value={shown.value}
            onChange={shown.onChange}
            items={[
              {
                value: "Timeline",
                label: "Timeline",
                content: (
                  <RecordBody>
                    <Request task={task} />
                    {task.status === "completed" && (
                      <StageStrip
                        text={`Completed in ${durationText(task.durationMs)}`}
                        more={tookWords(task)}
                      />
                    )}
                    <Happened
                      task={task}
                      blueprint={blueprint}
                      entries={entries}
                      now={now}
                      stages={stages}
                    />
                    {task.status === "completed" && (
                      <SideCard title="Summary">
                        <Text
                          look="note"
                          text="Not built yet: the last stage's own summary of the work is not shown here."
                        />
                      </SideCard>
                    )}
                    <DetailSlot views={views} />
                  </RecordBody>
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
          toTimeline={toTimeline}
        />
      </Record>
    </>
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
  const late = [course, evidence, closed, checkpoints, messages, ahead].some(
    (read) => read.data === undefined && !read.isError,
  );
  const waiting =
    task.data === undefined ||
    map.data === undefined ||
    (task.data !== null && late);
  return { task, map, course, evidence, messages, waiting };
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
      <VisitPage
        place={props}
        task={task.data.task}
        blueprint={map.data ?? null}
        now={task.data.now}
      >
        <LooksFinishedFirst task={task.data.task}>
          <Whole
            task={task.data.task}
            blueprint={map.data ?? null}
            course={course.data ?? NO_COURSE}
            evidence={evidence.data ?? null}
            messages={messages.data ?? NO_MESSAGES}
            now={task.data.now}
          />
        </LooksFinishedFirst>
      </VisitPage>
    </Content>
  );
}
