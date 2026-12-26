/**
 * What happened to a task, in a window of its own: the stage the task is in, and the earlier ones
 * a person brought back; its first row says how many there are, and brings them back or takes them
 * away. The newest row is open and every other is closed, but for those of a stage that
 * was opened. While a person reads further up, what they see neither closes nor leaves.
 */
import { useMemo, useState } from "react";
import { queuedFor } from "../../data/doing.ts";
import { titledOf } from "../../data/title.ts";
import { spentText } from "../../kit/format.ts";
import { FollowWindow, type PutOver } from "../../kit/follow-window.tsx";
import { NothingYet, RecordBody } from "../../kit/record.tsx";
import {
  StageList,
  StagePlace,
  StagesBefore,
  StageStrip,
} from "../../kit/stage-list.tsx";
import { useNarrow } from "../dashboard/narrow.ts";
import { TimeOfStage } from "./elapsed-stage.tsx";
import type { TaskSpent } from "./elapsed.ts";
import type { Entry } from "./entry.ts";
import { FactoryChanged, isOnOlderFiles } from "./factory-changed.tsx";
import { isOnItsWay } from "./messages.ts";
import { isStarting } from "./path.ts";
import { onlyAnswerOf, Opened } from "./opened.tsx";
import type { BlueprintData, TaskData } from "./reads.ts";
import { Row } from "./row.tsx";
import { tookFacts } from "./rows.ts";
import {
  currentVisitOf,
  type Placed,
  placedOf,
  type ShownStages,
  splitAt,
  visitPlaceId,
} from "./shown-stages.ts";
import { DetailSlot, type taskViews } from "./slots.tsx";
import { visitOf } from "./small-steps.ts";
import { Starting } from "./starting.tsx";
import { Told } from "./told.tsx";
import { durationText } from "./words.ts";

/** In pixels: under it the page is one column (`--ofs-bar-two`), with the path under the timeline. */
const ONE_COLUMN = 1220;

/** Whether the task's path stands out of sight of its timeline. */
export const useOneColumn = () => useNarrow(ONE_COLUMN);

/** What the timeline shows by itself: from which visit on, and which row is open. */
interface Shows {
  readonly from: number;
  readonly newest: string | undefined;
}

interface TimelineProps {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  /** What happened, oldest first; the messages on their way are among it. */
  readonly entries: readonly Entry[];
  readonly now: string;
  readonly stages: ShownStages;
  /** Where its time went, where the server says it. */
  readonly spent: TaskSpent | undefined;
}

/** A command that waits to run again has a card of its own in place of its row. */
const isWaiting = (entry: Entry) =>
  entry.kind === "course" && entry.visit.command?.wait !== undefined;

/** The row of a stage, under which what happened in it is shown. */
const isHead = (entry: Entry) =>
  entry.kind === "stage" ||
  (entry.kind === "course" &&
    entry.visit.part === undefined &&
    !isWaiting(entry));

/** The first row of a visit, under which its time stands once it is open. */
const isStageRow = (entry: Entry) => isHead(entry) || isWaiting(entry);

/** Whether an opened stage shows what happened after this row: its worker's, or its own without one. */
const isBeforeOpened = (ofVisit: readonly Placed[], entry: Entry) =>
  ofVisit.findLast((one) => one.entry.kind === "workers" || isHead(one.entry))
    ?.entry === entry;

/** Whether the task recorded anything of a visit that this row of it could open to. */
const canOpen = (task: TaskData, n: number, entry: Entry) =>
  !isWaiting(entry) &&
  (entry.kind === "course" ||
    (entry.kind === "stage" && entry.reviewed === true) ||
    task.stageVisits[n - 1]?.worker !== undefined ||
    onlyAnswerOf(task, n) !== undefined);

/** What a queued task waits for: the one that goes first, or else a slot of the runner. */
const queuedText = ({ queue, runtimeAlive }: TaskData): string =>
  queue?.first === undefined
    ? queuedFor(runtimeAlive)
    : `First: ${titledOf(queue.first).text}`;

interface ListedProps {
  readonly entry: Entry;
  readonly shown: readonly Placed[];
  readonly shows: Shows;
  readonly task: TaskData;
  readonly now: string;
  readonly stages: ShownStages;
}

/** One row; of a visit that was opened it is open, and the visit's first says where it is. */
function Listed(props: ListedProps) {
  const { entry, shows, task, now } = props;
  const n = visitOf(entry);
  return n === undefined ? (
    <Row
      entry={entry}
      task={task}
      now={now}
      newest={entry.id === shows.newest}
    />
  ) : (
    <OfVisit {...props} n={n} />
  );
}

/**
 * The visit of the newest row is open until a person closes it, and so is the one the task failed
 * in, whatever came after it: a note, or that it was settled.
 */
const opensByItself = (
  task: TaskData,
  n: number,
  ofVisit: readonly Placed[],
  newest: string | undefined,
) =>
  ofVisit.some(({ entry }) => entry.id === newest) ||
  (task.status === "failed" && n === task.stageVisits.length);

/**
 * A press on the row of a visit: one the path alone brought back goes away once it is closed, any
 * other stays there, as does one whose conversation is open.
 */
function turnRow(
  { stages, shows, task }: ListedProps,
  n: number,
  open: boolean,
): void {
  if (open || n >= shows.from || stages.isAmongAll(n) || stages.isTalking(n))
    stages.turn(n, open);
  else stages.close(n, `path/${task.stageVisits[n - 1]?.stage ?? ""}`);
}

function OfVisit(props: ListedProps & { readonly n: number }) {
  const { entry, shown, shows, task, now, stages, n } = props;
  const newest = entry.id === shows.newest;
  const opened = stages.isOpen(n);
  const ofVisit = shown.filter((one) => visitOf(one.entry) === n);
  const isNewest = opensByItself(task, n, ofVisit, shows.newest);
  const open = opened || (!stages.isShut(n) && isNewest);
  const fold = {
    open,
    onPress: () => turnRow(props, n, !open),
  };
  // An opened one with nothing to show still has what closes it.
  const folds = opened || canOpen(task, n, entry);
  return (
    <>
      {(opened || stages.isTalking(n)) && ofVisit[0]?.entry === entry && (
        <StagePlace id={visitPlaceId(n)} />
      )}
      <Row
        entry={entry}
        task={task}
        now={now}
        newest={newest && !stages.isShut(n)}
        {...(folds && { fold })}
      />
      {open && isStageRow(entry) && <TimeOfStage task={task} n={n} />}
      {open && isBeforeOpened(ofVisit, entry) && (
        <Opened task={task} n={n} now={now} />
      )}
    </>
  );
}

function Rows(
  props: Omit<TimelineProps, "entries"> & {
    readonly placed: readonly Placed[];
    readonly shows: Shows;
    readonly putOver: PutOver;
  },
) {
  const { task, blueprint, placed, shows, now, stages, putOver } = props;
  const { shown, earlier } = splitAt(placed, shows.from, stages);
  const listed = { shown, shows, task, now, stages };
  return (
    <StageList label="What happened, stage by stage">
      {isStarting(task) && <Starting task={task} blueprint={blueprint} />}
      {earlier.count > 0 && (
        <StagesBefore
          text={`${earlier.count.toLocaleString("en-US")} earlier ${earlier.count === 1 ? "stage" : "stages"}`}
          open={earlier.open}
          onPress={() => putOver(() => stages.turnAll(!earlier.open))}
        />
      )}
      {shown.map(({ entry }) => (
        <Listed key={entry.id} entry={entry} {...listed} />
      ))}
      <FactoryChanged task={task} />
      <Told task={task} now={now} />
    </StageList>
  );
}

export function Timeline(
  props: TimelineProps & { readonly views: ReturnType<typeof taskViews> },
) {
  const { task, entries, stages, views, spent } = props;
  const placed = useMemo(
    () => placedOf(entries.filter((entry) => !isOnItsWay(entry))),
    [entries],
  );
  const shows: Shows = {
    from: currentVisitOf(entries),
    newest: entries.at(-1)?.id,
  };
  const completed = task.status === "completed";
  // Where a conversation is open already, the timeline is shown at it.
  const [talk] = useState(
    () => task.stageVisits.findIndex((_, at) => stages.isTalking(at + 1)) + 1,
  );
  return (
    <FollowWindow
      label="Timeline"
      // The line over a stage that says how long it took is no row that arrives.
      rows={placed
        .filter(({ entry }) => entry.kind !== "worked")
        .map(({ entry }) => entry.id)}
      shows={shows}
      turned={stages.opened}
      at={stages.at ?? (talk === 0 ? undefined : visitPlaceId(talk))}
    >
      {(seen, putOver) => (
        <RecordBody>
          {completed && (
            <StageStrip
              text={`Completed in ${
                spent === undefined
                  ? durationText(task.durationMs)
                  : spentText(spent.seconds)
              }`}
              facts={tookFacts(task)}
            />
          )}
          {/* The rows come last: the window opens at its end, which is the newest of them. */}
          <DetailSlot views={views} />
          {task.status === "queued" && entries.length === 0 ? (
            <>
              <NothingYet title="Nothing has run yet" text={queuedText(task)} />
              {isOnOlderFiles(task) && (
                <StageList label="Before it starts">
                  <FactoryChanged task={task} />
                </StageList>
              )}
            </>
          ) : (
            <Rows {...props} placed={placed} shows={seen} putOver={putOver} />
          )}
        </RecordBody>
      )}
    </FollowWindow>
  );
}
