/**
 * The page of one task: what stops it, its name and state, what happened to it stage by stage with
 * its gates in their places, and beside that the facts about it and its path through the blueprint.
 * It reads and changes nothing. Where a person would act it shows the command to copy, and what the
 * control room cannot do yet is drawn where it will be, switched off.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Composer } from "../../kit/gate-card.tsx";
import { ClosedGateLine } from "../../kit/gate-lines.tsx";
import { Link } from "../../kit/link.tsx";
import { Chip } from "../../kit/pill.tsx";
import {
  NothingYet,
  PlainPill,
  QuietLine,
  Record,
  RecordBody,
  RecordHead,
  RequestBubble,
  RequestCard,
  SideCard,
  Strip,
} from "../../kit/record.tsx";
import {
  AttemptLine,
  EventLine,
  GateLine,
  SettledLine,
  StageCard,
  StageList,
  StageRow,
  StageStrip,
  StageWorkers,
  StartingCard,
  StartingLine,
  WorkedFor,
  WorkerLine,
} from "../../kit/stage-list.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import {
  closedGateRows,
  closedGatesQuery,
  closedHow,
  useClosedGates,
} from "./closed-gates.tsx";
import { START_COMMAND } from "./commands.ts";
import { Hold, OpenGate } from "./gate.tsx";
import { Over } from "./over.tsx";
import { firstStage, isStarting, notStarted } from "./path.ts";
import {
  type BlueprintData,
  blueprintQuery,
  type TaskData,
  taskQuery,
} from "./reads.ts";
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
import { CommandButton, IN_TERMINAL, pillOf, StatePill } from "./state.tsx";
import { ago, durationText, knownAs, nameOf, startedByWords } from "./words.ts";

function Row(props: {
  readonly entry: Entry;
  readonly task: TaskData;
  readonly now: string;
}) {
  const { entry, task, now } = props;
  switch (entry.kind) {
    case "worked":
      return <WorkedFor text={entry.text} />;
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
      // The attempts say more than the one line of the worker, where there are any to show.
      return (
        <StageWorkers text={entry.text}>
          {entry.attempts.length === 0
            ? entry.workers.map((worker) => (
                <WorkerLine key={worker.name} {...worker} />
              ))
            : entry.attempts.map(({ output, ...attempt }) => (
                <AttemptLine
                  key={attempt.attempt}
                  {...attempt}
                  output={output ? "Show output" : undefined}
                />
              ))}
        </StageWorkers>
      );
    case "resolved":
      return (
        <SettledLine
          what="Marked resolved"
          pill={
            <PlainPill
              icon="check"
              text={entry.commit === undefined ? "Resolved" : "Resolved ·"}
              code={entry.commit?.slice(0, 7)}
            />
          }
          who={entry.by}
          by={`by ${entry.by} · ${entry.when}`}
          note={entry.note}
        />
      );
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
            worker={
              task.stageVisits.findLast(
                ({ stage }) => stage === entry.gate.stage,
              )?.worker
            }
            now={now}
          />
        </StageCard>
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

/** Where the task stands, for the line of the reply's place. */
function contextOf(task: TaskData): string {
  const at = task.stage === undefined ? "" : `at ${task.stage} · `;
  return `${at}${pillOf(task).word.toLowerCase()}`;
}

/** The sources of what happened: the task's own log, then each plugin's observations. */
const SOURCES: readonly Source[] = [visitRows, gateRows, observationRows([])];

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

/** A task no stage of which has begun: where it starts, and the stages ahead of it. */
function Starting(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
}) {
  const { task, blueprint } = props;
  const first = firstStage(blueprint);
  const ahead = blueprint === null ? [] : notStarted(task, blueprint);
  return (
    <>
      <StartingLine text="Starting task…" />
      <StartingCard
        title={
          first === undefined ? (
            "Starting"
          ) : (
            <>
              Starting at <code>{first.name}</code>, the first stage of the{" "}
              {task.factory.name} blueprint
            </>
          )
        }
        look={first === undefined ? undefined : stageLook(first.name)}
        label="Path through the blueprint"
        stages={ahead.map((name) => ({
          name,
          look: stageLook(name),
          text: blueprint?.stages.find((stage) => stage.name === name)
            ?.description,
        }))}
        foot="Runner: this machine · Queue position: starting now"
      />
    </>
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
  return <RequestBubble label="The request" text={task.request} />;
}

/** Under what happened: where a reply will be written, once a stage has begun. */
function Reply({ task }: { readonly task: TaskData }) {
  if (task.status === "queued" || isStarting(task))
    return (
      <QuietLine text="You can message the task once its first stage starts." />
    );
  const worker = task.stageVisits.findLast((visit) => visit.worker)?.worker;
  return (
    <Composer
      to={worker ?? "the worker"}
      context={contextOf(task)}
      hint="Messages to a worker cannot be sent yet."
    />
  );
}

/** The views of a task, as the design's row of tabs has them; what is not built is a tab that is off. */
const NOT_BUILT_VIEWS = ["Evidence", "Documents"].map((label) => ({
  value: label,
  label,
  content: null,
  disabled: true,
  hint: "Not built yet",
}));

const stay = () => {};

function Happened(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly now: string;
}) {
  const { task, blueprint, now } = props;
  const starting = isStarting(task);
  const closed = useClosedGates(task);
  const entries = useMemo(
    () =>
      entriesOf(
        task,
        now,
        [...SOURCES, closedGateRows(closed)],
        blueprint === null || starting || task.status === "queued"
          ? []
          : notStarted(task, blueprint),
      ),
    [task, blueprint, now, starting, closed],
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
  readonly now: string;
}) {
  const { task, blueprint, now } = props;
  const views = taskViews();
  const queued = task.status === "queued";
  const ended = task.status === "failed" || task.status === "cancelled";
  return (
    <>
      {queued && !task.runtimeAlive && (
        <Strip
          label="The runner is offline"
          title="The local runner is offline."
          text="Queued tasks start as soon as it is back."
          action={
            <CommandButton
              look="primary"
              text="Start runner"
              title="Start a runner"
              about={IN_TERMINAL}
              command={START_COMMAND}
            />
          }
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
              <StatePill task={task} />
              {task.resolved !== undefined && (
                <PlainPill icon="check" text="Resolved" />
              )}
              <StartedChip task={task} />
            </>
          }
          facts={startedWords(task, now)}
        />
        <SummarySlot views={views} />
        <Tabs
          label="Views of the task"
          value="Timeline"
          onChange={stay}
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
                  <Happened task={task} blueprint={blueprint} now={now} />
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
            ...NOT_BUILT_VIEWS,
          ]}
        />
        <Reply task={task} />
      </Record>
    </>
  );
}

/** After the factory in the top bar: the way back to the tasks, and the name of this one. */
function useCrumbs({ factory, task: id = "" }: PageProps) {
  const { ask } = useServices();
  const { data } = useQuery(taskQuery(ask, factory, id));
  return [
    { label: "Tasks", to: pageAddress(factory, "tasks") },
    { label: data?.task === undefined ? id : nameOf(data.task) },
  ];
}

export { useCrumbs as crumbs };

export function Page({ factory, task: id = "" }: PageProps) {
  const { ask } = useServices();
  const task = useQuery(taskQuery(ask, factory, id));
  const map = useQuery(blueprintQuery(ask, factory));
  const closed = useQuery(closedGatesQuery(ask, factory, id));
  // All three, so that the page is drawn once and nothing of it moves when a later one arrives.
  if (
    task.data === undefined ||
    map.data === undefined ||
    closed.data === undefined
  ) {
    if (task.isError)
      return (
        <Unavailable
          what="The server's answer about this task cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
          action={<Command command="ofs ui --next" />}
        />
      );
    return (
      <Content state={{ kind: "loading", label: "Loading the task" }}>
        {null}
      </Content>
    );
  }
  if (task.data === null)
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
      <Whole task={task.data.task} blueprint={map.data} now={task.data.now} />
    </Content>
  );
}
