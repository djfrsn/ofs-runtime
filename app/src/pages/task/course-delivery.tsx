/**
 * A delivery among what happened: its row. What it left stands under it when it is opened
 * (`opened.tsx`).
 */
import { type BodyEnd, RuntimeRow } from "../../kit/stage-body.tsx";
import type { StageEnd, StageFold } from "../../kit/stage-list.tsx";
import type { CoursePart } from "./course-fold.ts";
import type { DeliveryData, SyncData } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import { StageNow } from "./stage-now.tsx";
import { talkOf } from "./stage-open.tsx";

/** A row of a stage list ends in more ways than a body's row has marks for. */
export const bodyEnd = (end: StageEnd | undefined): BodyEnd =>
  end === undefined || end === "held" || end === "idle" ? "stopped" : end;

/** A look at the target that did not let the delivery go on. */
const STOPPED = new Set(["conflict", "refused", "blocked", "failed"]);

/** The sync that stopped the delivery: its last, when nothing was pushed after it. */
function stoppedAt(delivery: DeliveryData): SyncData | undefined {
  const last = delivery.syncs.at(-1);
  return last !== undefined &&
    STOPPED.has(last.outcome) &&
    delivery.pushed === undefined
    ? last
    : undefined;
}

/** What the delivery came to, after what its row said of the time it took. */
export function deliveryWords(delivery: DeliveryData, said: string): string {
  const { pullRequest, pushed } = delivery;
  if (delivery.failed !== undefined) return "Delivery failed";
  const stopped = stoppedAt(delivery);
  if (stopped !== undefined)
    return `Update from ${stopped.base ?? delivery.base ?? "the target"} · ${stopped.outcome}`;
  const did =
    pullRequest !== undefined
      ? `${pullRequest.action === "opened" ? "opened" : "updated"} PR #${pullRequest.number}`
      : pushed !== undefined
        ? "pushed"
        : undefined;
  return [said, did].filter((part) => part).join(" · ");
}

interface BodyProps {
  readonly visit: CoursePart;
  readonly delivery: DeliveryData;
  readonly task: TaskData;
  readonly now: string;
  readonly fold?: StageFold | undefined;
}

/** The delivery's row: a look at the target that stopped it is not its failure. */
export function DeliveryBody(props: BodyProps) {
  const { visit, delivery, task, now } = props;
  const live = visit.row?.live;
  const stopped = stoppedAt(delivery);
  const failed = delivery.failed !== undefined;
  const halted = stopped !== undefined && !failed;
  const updating = delivery.pushed === undefined && delivery.syncs.length > 0;
  return (
    <RuntimeRow
      name={visit.stage}
      tile={updating ? "update" : "deliver"}
      words={
        halted ? (
          <>
            Update from{" "}
            <code>{stopped.base ?? delivery.base ?? "the target"}</code> ·{" "}
            {stopped.outcome}
            {visit.followedBy !== undefined && ` · ${visit.followedBy}`}
          </>
        ) : live !== undefined ? (
          <StageNow task={task} now={now} before={live.before} />
        ) : (
          [deliveryWords(delivery, visit.row?.words ?? ""), visit.followedBy]
            .filter(Boolean)
            .join(" · ")
        )
      }
      fold={props.fold}
      talk={talkOf(task, visit.n)}
      end={failed ? "fail" : halted ? "stopped" : bodyEnd(visit.row?.end)}
    />
  );
}
