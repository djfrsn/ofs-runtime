/**
 * The timeline as a waterfall: the task's stages on one time axis, one kind of time in colour and
 * the rest of each stage grey, or all kinds. The times of the rows add up to the time over them.
 */
import { useEffect, useEffectEvent } from "react";
import { partsText, type TimeKind } from "../../kit/elapsed.tsx";
import { ScrollWindow } from "../../kit/follow-window.tsx";
import type { StageEnd } from "../../kit/stage-list.tsx";
import {
  type FallRest,
  type FallRow,
  FallStrip,
  type FallTime,
  Waterfall,
} from "../../kit/waterfall.tsx";
import {
  type AttemptSpent,
  secondsOf,
  type Spent,
  type TaskSpent,
  type VisitSpent,
} from "./elapsed.ts";
import { type Axis, axisOf, trackOf } from "./elapsed-axis.ts";
import {
  type ElapsedView,
  type Picked,
  STRIP_ID,
  useSpent,
} from "./elapsed-view.ts";
import type { TaskData } from "./reads.ts";
import { attemptEnd, endOfVisit } from "./rows.ts";

/** Under it, in seconds, a stage has no row of its own while all kinds are shown. */
const SHORT = 2;

const counted = (count: number, what: string) =>
  `${count.toLocaleString("en-US")} ${what}${count === 1 ? "" : "s"}`;

/** Which visits have a row, and which are folded into one. */
function splitVisits(spent: TaskSpent, kind: TimeKind | undefined) {
  const last = spent.visits.at(-1);
  const hasRow = (visit: VisitSpent) =>
    kind !== undefined
      ? secondsOf(visit, kind) > 0
      : visit.seconds >= SHORT ||
        visit === last ||
        // The time before the first stage is no stage, and is not counted among them.
        (visit.n === undefined && visit.seconds > 0);
  return {
    shown: spent.visits.filter(hasRow),
    folded: spent.visits.filter(
      (visit) => !hasRow(visit) && visit.n !== undefined,
    ),
  };
}

/** How an attempt ended; the last one of a visit that goes on is where the visit is. */
function endOfAttempt(
  task: TaskData,
  n: number,
  attempt: number,
  visitEnd: StageEnd,
): StageEnd {
  const all = task.stageVisits[n - 1]?.attempts ?? [];
  const one = all.find((each) => each.attempt === attempt);
  if (one === undefined) return visitEnd;
  const isOpen = one.endedAt === undefined && one.outcome === undefined;
  return isOpen && one === all.at(-1) ? visitEnd : attemptEnd(one).end;
}

function timeOf(
  spent: Spent & { readonly attempts?: VisitSpent["attempts"] },
  stretches: AttemptSpent["stretches"],
  axis: Axis,
  kind: TimeKind | undefined,
): FallTime {
  return {
    ...trackOf(stretches, axis, kind),
    seconds: kind === undefined ? spent.seconds : secondsOf(spent, kind),
    says: kind === undefined ? partsText(spent.parts) || undefined : undefined,
  };
}

export function ElapsedTimeline(props: {
  readonly task: TaskData;
  readonly now: string;
  readonly view: ElapsedView;
  readonly picked: Picked;
}) {
  const { task, now, view, picked } = props;
  const spent = useSpent(task);
  const part = spent?.parts.find((one) => one.kind === picked);
  // A later read may split the time of a kind into others: with nothing left of it, all are shown.
  const isGone = spent !== undefined && picked !== "all" && part === undefined;
  const forget = useEffectEvent(view.forget);
  useEffect(() => {
    if (isGone) forget();
  }, [isGone]);
  if (spent === undefined) return null;
  const kind = part?.kind;
  const axis = axisOf(spent);
  const { shown, folded } = splitVisits(spent, kind);
  const rows = shown.map((visit): FallRow => {
    const { n = 0, attempts } = visit;
    const end = n === 0 ? "done" : endOfVisit(task, n, now);
    const stretches = attempts.flatMap((one) => one.stretches);
    return {
      ...timeOf(visit, stretches, axis, kind),
      id: String(n),
      stage: visit.stage,
      visit: visit.visit,
      end,
      attempts:
        attempts.length < 2
          ? []
          : attempts.map((one) => ({
              ...timeOf(one, one.stretches, axis, kind),
              attempt: one.attempt,
              end: endOfAttempt(task, n, one.attempt, end),
            })),
      open: view.rows.has(n),
      onTurn: () => view.turnRow(n),
    };
  });
  const rest: FallRest | undefined =
    folded.length === 0
      ? undefined
      : kind !== undefined
        ? {
            text: counted(folded.length, "other stage"),
            onPress: view.all,
          }
        : {
            text: `${counted(folded.length, "stage")} under ${SHORT}s`,
            seconds: folded.reduce((sum, { seconds }) => sum + seconds, 0),
          };
  const leave = () => {
    view.leave();
    // What had the focus is gone: it goes to the timeline that is back.
    document
      .querySelector<HTMLElement>(".ofs-window")
      ?.focus({ preventScroll: true });
  };
  return (
    <>
      {part === undefined ? (
        <FallStrip
          id={STRIP_ID}
          name="Elapsed time"
          seconds={spent.seconds}
          closes="Close"
          onClose={leave}
        />
      ) : (
        <FallStrip
          id={STRIP_ID}
          {...part}
          closes="Show all areas"
          onClose={view.all}
        />
      )}
      <ScrollWindow label="Elapsed time, stage by stage">
        <Waterfall
          label={
            part === undefined
              ? "Elapsed time of each stage"
              : `${part.name} of each stage`
          }
          ticks={axis.ticks}
          rows={rows}
          rest={rest}
        />
      </ScrollWindow>
    </>
  );
}
