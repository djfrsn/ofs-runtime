/** The rows of the queue that a draft has none of: what has begun, and the card of what comes next. */
import { Button } from "../kit/button.tsx";
import { numberText } from "../kit/format.ts";
import { Icon } from "../kit/icon.tsx";
import { taskAddress } from "../shell/address.ts";
import { type Column, nowShown } from "./board-model.ts";
import {
  Grip,
  type InDraft,
  LitWords,
  type OnBoard,
  Under,
} from "./draft-rows.tsx";
import type { MarkId } from "./model.ts";
import { Mark } from "./plan-parts.tsx";
import type { QueuedTask } from "./queue-reads.ts";

const FREE = "Next free slot";

/** What stands at the end of a row that has begun; nothing for one that runs. */
function endOf({ state }: QueuedTask, mark: MarkId): string | undefined {
  if (state === "failed") return "Failed";
  if (state === "cancelled") return "Cancelled";
  if (mark === "person") return "Needs you";
  return mark === "paused" ? "Paused" : undefined;
}

function NowRow(props: {
  readonly factory: string;
  readonly task: QueuedTask;
  /** It has begun, waits for a slot, and gets the next one that frees. */
  readonly free: boolean;
  readonly board: OnBoard;
}) {
  const { factory, task, free, board } = props;
  const { key, title, taskId } = task;
  const { mark, says } = board.standing(task);
  const end = endOf(task, mark);
  const lit = board.lit(key);
  return (
    <li
      className="ofs-queue-now"
      data-mark={mark}
      data-lit={lit}
      data-free={free || undefined}
      title={free ? FREE : undefined}
      {...board.row(key)}
    >
      <Mark of={mark} says={says} />
      {taskId === null ? (
        <span>{title}</span>
      ) : (
        <a href={taskAddress(factory, taskId)}>{title}</a>
      )}
      {free && <span className="kit-spoken">{FREE}</span>}
      <LitWords of={lit} />
      {end !== undefined && (
        // Its mark has said that it needs the person.
        <b aria-hidden={end === says || undefined}>{end}</b>
      )}
      {task.paused &&
        board.end({ keys: [key], name: title, grip: `task ${key}` }, task)}
    </li>
  );
}

/** What has begun in a lane; of many the first, and how many more. */
export function Now(props: {
  readonly factory: string;
  readonly column: Column;
  readonly board: OnBoard;
  readonly open: boolean;
  readonly onTurn: () => void;
}) {
  const { factory, column, board, open, onTurn } = props;
  const { now, title } = column;
  const shown = nowShown(now, open);
  const more = now.length - nowShown(now, false).length;
  if (now.length === 0)
    return <p className="ofs-queue-none">Nothing running</p>;
  return (
    <>
      <ol aria-label={`${title}, now`}>
        {shown.map((task) => (
          <NowRow
            key={task.key}
            factory={factory}
            task={task}
            free={task.key === column.free}
            board={board}
          />
        ))}
      </ol>
      {more > 0 && (
        <button
          type="button"
          className="ofs-queue-more"
          aria-expanded={open}
          onClick={onTurn}
        >
          {open ? "Show less" : `${numberText(more)} more running`}
        </button>
      )}
    </>
  );
}

/** What comes next in a lane. Paused, by the lane or by the queue, it is dashed. */
export function Next(props: {
  readonly column: Column;
  /** The lane is paused, or the whole queue. */
  readonly held: boolean;
  readonly draft: InDraft;
  readonly board: OnBoard;
  readonly onResume: (lane: string) => void;
}) {
  const { column, held, draft, board, onResume } = props;
  const { next, lane, paused, free } = column;
  return (
    <>
      {paused && lane !== undefined && (
        <div className="ofs-queue-held">
          <span>Paused</span>
          {draft.may && (
            <Button
              size="small"
              aria-label={`Resume ${lane}`}
              onClick={() => onResume(lane)}
            >
              <Icon name="play" size="small" />
              Resume
            </Button>
          )}
        </div>
      )}
      {next === undefined ? (
        <p className="ofs-queue-none">Nothing queued</p>
      ) : (
        <NextCard
          task={next}
          held={held}
          free={next.key === free && !held}
          draft={draft}
          board={board}
        />
      )}
    </>
  );
}

function NextCard(props: {
  readonly task: QueuedTask;
  readonly held: boolean;
  readonly free: boolean;
  readonly draft: InDraft;
  readonly board: OnBoard;
}) {
  const { task, held, free, draft, board } = props;
  const { key, title, feature, waitsFor } = task;
  const of = { keys: [key], name: title, grip: `task ${key}` };
  const { mark, says } = held
    ? { mark: "paused" as const, says: "Paused" }
    : board.standing(task);
  const lit = board.lit(key);
  return (
    <div
      className="ofs-queue-next"
      {...board.row(key)}
      data-lift={key}
      data-name={title}
      data-next
      data-held={held || undefined}
      data-free={free || undefined}
      data-lit={lit}
      data-lifted={draft.lifted.has(key) || undefined}
      title={free ? FREE : undefined}
    >
      <Grip of={of} draft={draft} />
      <span className="ofs-draft-mark" title={says}>
        <Mark of={mark} says={says} />
      </span>
      <div className="ofs-draft-words">
        <button
          type="button"
          className="ofs-draft-title"
          data-opens={key}
          onClick={({ currentTarget }) => draft.onTask(key, currentTarget)}
        >
          {title}
        </button>
        {free && <span className="kit-spoken">{FREE}</span>}
        <LitWords of={lit} />
        {feature !== null && (
          <span className="ofs-queue-feature">{feature}</span>
        )}
        <Under task={task} after={waitsFor} draft={draft} />
      </div>
      {task.paused && board.end(of, task)}
    </div>
  );
}
