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
import { Link } from "../../kit/link.tsx";
import { Chip } from "../../kit/pill.tsx";
import {
  Record,
  RecordBody,
  RecordHead,
  RequestBubble,
  SideCard,
} from "../../kit/record.tsx";
import {
  EventLine,
  GateLine,
  StageCard,
  StageList,
  StageRow,
  StageStrip,
  StageWorkers,
  WorkedFor,
  WorkerLine,
} from "../../kit/stage-list.tsx";
import { Text } from "../../kit/text.tsx";
import { pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import { Hold, OpenGate } from "./gate.tsx";
import { Over } from "./over.tsx";
import { notStarted } from "./path.ts";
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
import { pillOf, StatePill } from "./state.tsx";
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
      return <StageRow name={entry.name} words={entry.words} end={entry.end} />;
    case "workers":
      return (
        <StageWorkers text={entry.text}>
          {entry.workers.map((worker) => (
            <WorkerLine key={worker.name} {...worker} />
          ))}
        </StageWorkers>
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
          <OpenGate gate={entry.gate} now={now} />
        </StageCard>
      );
    case "hold":
      return (
        <StageCard>
          <Hold hold={entry.hold} task={task} />
        </StageCard>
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

function Whole(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly now: string;
}) {
  const { task, blueprint, now } = props;
  const entries = useMemo(
    () =>
      entriesOf(
        task,
        now,
        SOURCES,
        blueprint === null ? [] : notStarted(task, blueprint),
      ),
    [task, blueprint, now],
  );
  const views = taskViews();
  const who = startedByWords(task);
  const started = [
    who === undefined ? "Started" : `Started by ${who}`,
    ago(task.createdAt, now),
    task.status === "completed" && task.finishedAt !== undefined
      ? `finished ${ago(task.finishedAt, now)}`
      : undefined,
  ].filter((part) => part !== undefined);
  const worker = task.stageVisits.findLast((visit) => visit.worker)?.worker;
  const { startedBy } = task;
  return (
    <Record
      over={
        task.status === "failed" || task.status === "cancelled" ? (
          <Over task={task} />
        ) : undefined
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
            {task.resolved !== undefined && <Chip text="Resolved" />}
            {startedBy !== undefined && (
              <Chip
                text={
                  startedBy.kind === "manual" ? "Manual" : startedBy.automation
                }
                detail={
                  startedBy.kind === "manual"
                    ? "Started by hand"
                    : `Started by the poll trigger ${startedBy.automation} for ${startedBy.key}`
                }
              />
            )}
          </>
        }
        facts={started.join(" · ")}
      />
      <SummarySlot views={views} />
      <RecordBody>
        <RequestBubble label="The request" text={task.request} />
        {task.status === "completed" && (
          <StageStrip
            text={`Completed in ${durationText(task.durationMs)}`}
            more={tookWords(task)}
          />
        )}
        <StageList label="What happened, stage by stage">
          {entries.map((entry) => (
            <Row key={entry.id} entry={entry} task={task} now={now} />
          ))}
        </StageList>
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
      <Composer
        to={worker ?? "the worker"}
        context={contextOf(task)}
        hint="Messages to a worker cannot be sent yet."
      />
    </Record>
  );
}

export function Page({ factory, task: id = "" }: PageProps) {
  const { ask } = useServices();
  const task = useQuery(taskQuery(ask, factory, id));
  const map = useQuery(blueprintQuery(ask, factory));
  // Both, so that the page is drawn once and nothing of it moves when the second arrives.
  if (task.data === undefined || map.data === undefined) {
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
