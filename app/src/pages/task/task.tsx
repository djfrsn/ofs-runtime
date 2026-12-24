/**
 * The page of one task: what stops it, its name and state, what happened to it stage by stage with
 * its gates in their places, and beside that the facts about it and its path through the blueprint.
 * A person acts from it (`act.tsx`, `reply.tsx`); a session that may not is shown the command to
 * copy, and what the control room cannot do yet is drawn where it will be, switched off.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { flushSync } from "react-dom";
import { Command } from "../../kit/command.tsx";
import { HeadCancel } from "./act.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { ClosedGateLine } from "../../kit/gate-lines.tsx";
import { Link } from "../../kit/link.tsx";
import { Chip } from "../../kit/pill.tsx";
import {
  NothingYet,
  Record,
  RecordBody,
  RecordHead,
  RequestBubble,
  RequestCard,
  SideCard,
  Strip,
} from "../../kit/record.tsx";
import {
  EventLine,
  GateLine,
  StageCard,
  StageList,
  StageRow,
  StageStrip,
} from "../../kit/stage-list.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { SentMessage } from "../../kit/thread.tsx";
import { pageAddress } from "../../shell/address.ts";
import { StartRunner } from "../../shell/runner-acts.tsx";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import {
  closedGateRows,
  closedGatesQuery,
  closedHow,
  useClosedGates,
} from "./closed-gates.tsx";
import { CourseBody, courseRows } from "./course.tsx";
import { CriteriaEntry, criteriaRows } from "./criteria.tsx";
import { type CourseData, courseQuery, NO_COURSE } from "./depth-reads.ts";
import { type EvidenceData, evidenceQuery } from "./evidence-reads.ts";
import { Hold, OpenGate } from "./gate.tsx";
import {
  messageRows,
  type MessagesData,
  messagesQuery,
  NO_MESSAGES,
} from "./messages.ts";
import { Over } from "./over.tsx";
import { isStarting, notStarted } from "./path.ts";
import {
  type BlueprintData,
  blueprintQuery,
  type TaskData,
  taskQuery,
} from "./reads.ts";
import { Reply } from "./reply.tsx";
import {
  type Entry,
  entriesOf,
  gateRows,
  observationRows,
  type Source,
  tookWords,
  visitRows,
} from "./rows.ts";
import { Side } from "./side.tsx";
import { DetailSlot, SummarySlot, taskViews } from "./slots.tsx";
import { stageLook } from "./stage-look.ts";
import { Starting } from "./starting.tsx";
import { Markdown } from "../../markdown.tsx";
import { Worked, Workers } from "./stage-open.tsx";
import { EndPills } from "./state.tsx";
import { LooksFinishedFirst, NearMatchRow } from "./looks-finished.tsx";
import { SettledRow, StepIn } from "./stepped-in.tsx";
import { useViews } from "./views.tsx";
import { VisitPage, useVisitCrumb } from "./visit.tsx";
import { ago, durationText, knownAs, nameOf, startedByWords } from "./words.ts";

function Row(props: {
  readonly entry: Entry;
  readonly task: TaskData;
  readonly now: string;
}) {
  const { entry, task, now } = props;
  switch (entry.kind) {
    case "worked":
      return <Worked entry={entry} task={task} />;
    case "stage":
      return (
        <StageRow
          name={entry.name}
          words={entry.words}
          end={entry.end}
          look={stageLook(entry.name)}
        />
      );
    case "workers":
      return <Workers entry={entry} task={task} />;
    case "criteria":
      return <CriteriaEntry entry={entry} task={task} now={now} />;
    case "course":
      return <CourseBody visit={entry.visit} task={task} now={now} />;
    case "resolved":
      return <SettledRow task={task} resolved={entry.resolved} now={now} />;
    case "near-match":
      return <NearMatchRow step={entry.step} now={now} />;
    case "step-in":
      return <StepIn step={entry.step} now={now} />;
    case "answered":
      return (
        <GateLine
          name={entry.name}
          answer={entry.answer}
          by={entry.by}
          detail={entry.detail}
        />
      );
    case "gate":
      return (
        <StageCard>
          <OpenGate
            key={entry.gate.id}
            gate={entry.gate}
            task={task}
            now={now}
          />
        </StageCard>
      );
    case "message":
      return (
        <SentMessage
          text={entry.text}
          delivered={entry.delivered}
          note={entry.note}
        />
      );
    case "hold":
      return (
        <StageCard>
          <Hold hold={entry.hold} task={task} />
        </StageCard>
      );
    case "closed":
      return (
        <ClosedGateLine
          name={entry.gate.gate}
          after={entry.gate.stage}
          how={closedHow(entry.gate)}
        />
      );
    case "event":
      return (
        <EventLine
          icon={entry.icon}
          text={entry.text}
          fail={entry.fail}
          from={entry.from}
        />
      );
  }
}

/**
 * The sources of what happened: the task's own log, what its visits did beyond their one line
 * (each right after its visit, as it has the visit's time), then each plugin's observations.
 */
const sourcesOf = (
  course: CourseData,
  evidence: EvidenceData | null,
  messages: MessagesData,
): readonly Source[] => [
  visitRows,
  courseRows(course),
  criteriaRows(evidence),
  gateRows,
  messageRows(messages),
  observationRows([]),
];

/** How it began, after its state: by hand, or the automation that asked for it. */
function StartedChip({ task }: { readonly task: TaskData }) {
  const { startedBy } = task;
  if (startedBy === undefined) return null;
  return startedBy.kind === "manual" ? (
    <Chip text="Manual" detail="Started by hand" />
  ) : (
    <Chip
      text={startedBy.automation}
      detail={`Started by the poll trigger ${startedBy.automation} for ${startedBy.key}`}
    />
  );
}

/** The request, as the words of the person who asked or as what an automation asked for. */
function Request({ task }: { readonly task: TaskData }) {
  const { startedBy } = task;
  if (task.status === "queued" && startedBy?.kind === "trigger")
    return (
      <RequestCard
        from="Request from the automation"
        name={startedBy.automation}
        about={startedBy.key}
        text={task.request}
      />
    );
  return (
    <RequestBubble label="The request">
      <Markdown text={task.request} />
    </RequestBubble>
  );
}

function Happened(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly course: CourseData;
  readonly evidence: EvidenceData | null;
  readonly messages: MessagesData;
  readonly now: string;
}) {
  const { task, blueprint, course, evidence, messages, now } = props;
  const starting = isStarting(task);
  const closed = useClosedGates(task);
  const entries = useMemo(
    () =>
      entriesOf(
        task,
        now,
        [...sourcesOf(course, evidence, messages), closedGateRows(closed)],
        blueprint === null ||
          starting ||
          task.status === "queued" ||
          // Its work is done: the stages it did not reach are not ahead of it.
          task.resolved !== undefined
          ? []
          : notStarted(task, blueprint),
      ),
    [task, blueprint, course, evidence, messages, now, starting, closed],
  );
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
      {entries.map((entry) => (
        <Row key={entry.id} entry={entry} task={task} now={now} />
      ))}
    </StageList>
  );
}

/** One quiet line after the marks: who started it and when, and when it finished. */
function startedWords(task: TaskData, now: string): string {
  const who = startedByWords(task);
  const began = task.status === "queued" ? "Queued" : "Started";
  return [
    who === undefined ? began : `Started by ${who}`,
    ago(task.createdAt, now),
    task.status === "completed" && task.finishedAt !== undefined
      ? `finished ${ago(task.finishedAt, now)}`
      : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
}

function Whole(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly course: CourseData;
  readonly evidence: EvidenceData | null;
  readonly messages: MessagesData;
  readonly now: string;
}) {
  const { task, blueprint, course, evidence, messages, now } = props;
  const views = taskViews(task);
  const shown = useViews(task, evidence, now);
  const queued = task.status === "queued";
  const ended =
    task.status === "failed" ||
    task.status === "cancelled" ||
    task.finishedByHand !== undefined;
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
          ended ? (
            <Over task={task} blueprint={blueprint} now={now} />
          ) : undefined
        }
        close={
          !isStarting(task) &&
          (task.status === "running" || task.status === "waiting_gate") &&
          (task.holds?.length ?? 0) === 0
        }
        side={<Side task={task} blueprint={blueprint} now={now} />}
      >
        <RecordHead
          back={{
            text: "Tasks",
            to: { kind: "inside", path: pageAddress(task.factory.id, "tasks") },
          }}
          title={nameOf(task)}
          known={knownAs(task)}
          rename="Rename the task"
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
                    course={course}
                    evidence={evidence}
                    messages={messages}
                    now={now}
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
        <Reply
          task={task}
          messages={messages}
          toTimeline={() => {
            // Drawn at once, so that what is looked for in it is there.
            if (shown.value !== "Timeline")
              flushSync(() => shown.onChange("Timeline"));
          }}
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
  const name = data?.task === undefined ? id : nameOf(data.task);
  // A visit in depth is one step further, and the task's name is then the way back to the task.
  const visit = useVisitCrumb(props, data?.task ?? undefined);
  return [
    { label: "Tasks", to: pageAddress(factory, "tasks") },
    ...(visit === undefined
      ? [{ label: name }]
      : [{ label: name, to: visit.back }, { label: visit.label }]),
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
  // Its read never fails: a server without the route is one that names no closed gate.
  const closed = useQuery(closedGatesQuery(ask, factory, id));
  const messages = useQuery(messagesQuery(ask, factory, id));
  const late = [course, evidence, closed, messages].some(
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
