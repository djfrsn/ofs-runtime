/**
 * A delivery among what happened: its row. What it left stands under it when it is opened
 * (`opened.tsx`).
 */
import { type BodyEnd, RuntimeRow } from "../../kit/stage-body.tsx";
import type { StageEnd, StageFold } from "../../kit/stage-list.tsx";
import { type CoursePart, followedFacts } from "./course-fold.ts";
import type { DeliveryData, SyncData } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import { StageSays } from "./stage-now.tsx";
import { pageOfVisit } from "./stage-open.tsx";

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

/**
 * What the delivery came to: the one thing its row says; `said` where it left nothing yet. Opened,
 * the pull request stands under the row with its number, which the row then leaves to it.
 */
export function deliveryWords(
  delivery: DeliveryData,
  said: string,
  opened = false,
): string {
  const { pullRequest, pushed } = delivery;
  if (delivery.failed !== undefined) return "Delivery failed";
  const stopped = stoppedAt(delivery);
  if (stopped !== undefined) {
    const base = stopped.base ?? delivery.base ?? "the target";
    return stopped.outcome === "conflict"
      ? `Conflict with ${base}`
      : `Update from ${base} ${stopped.outcome}`;
  }
  if (pullRequest !== undefined)
    return `${pullRequest.action === "opened" ? "Opened" : "Updated"} PR${opened ? "" : ` #${pullRequest.number}`}`;
  return pushed === undefined ? said : "Pushed";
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
  const { visit, delivery, task, now, fold } = props;
  const opened = fold?.open === true;
  const { words = "", brief = words } = visit.row ?? {};
  const stopped = stoppedAt(delivery);
  const failed = delivery.failed !== undefined;
  const halted = stopped !== undefined && !failed;
  const updating = delivery.pushed === undefined && delivery.syncs.length > 0;
  return (
    <StageSays
      live={visit.row?.live === true && !halted}
      task={task}
      now={now}
      said={{
        words: deliveryWords(delivery, opened ? brief : words, opened),
        facts: followedFacts(visit.followedBy),
      }}
    >
      {(said) => (
        <RuntimeRow
          name={visit.stage}
          visit={visit.visit}
          tile={updating ? "update" : "deliver"}
          {...said}
          fold={fold}
          to={pageOfVisit(task, visit.n)}
          end={failed ? "fail" : halted ? "stopped" : bodyEnd(visit.row?.end)}
        />
      )}
    </StageSays>
  );
}
