/** The tasks of a draft or of the queue under their features: their lines, their marks, and how they are moved. */
import type { KeyboardEvent, ReactNode } from "react";
import { numberText } from "../kit/format.ts";
import { Icon } from "../kit/icon.tsx";
import type { MarkId } from "./model.ts";
import {
  type Block,
  detailText,
  markOf,
  type Rail,
  type Row,
  rowsOf,
  type TasksByKey,
} from "./draft-model.ts";
import { NewsPill } from "./news.tsx";
import { Chevron, Mark } from "./plan-parts.tsx";
import type { QueuedTask } from "./queue-reads.ts";
import { countText } from "./queue-acts.ts";
import { TaskChip } from "./task-aside.tsx";
import "./drafts.css";

/** What the queue says of a task beside what a draft does. */
export interface OnBoard {
  /** How it stands: its mark, and what that says in full. */
  readonly standing: (task: QueuedTask) => {
    readonly mark: MarkId;
    readonly says: string;
  };
  /** The words under its name; nothing where its mark is enough. */
  readonly words: (task: QueuedTask) => ReactNode;
  /** What stands at the end of a row in the place of the way to the top. */
  readonly end: (of: Movable, task: QueuedTask | undefined) => ReactNode;
  /** How it is connected with the task the reader is at. */
  readonly lit: (key: string) => Lit | undefined;
  /** What says of a row where it is, so that it is found. */
  readonly row: (key: string) => object;
}

/** It is needed first, it waits, or it is the one the reader is at. */
export type Lit = "needed" | "waits" | "same";

const LIT_WORDS = {
  needed: "Needed first",
  waits: "Waits for this",
  same: undefined,
} satisfies Record<Lit, string | undefined>;

/** What every row needs beside its own data. */
export interface InDraft {
  readonly byKey: TasksByKey;
  /** Whether the reader may change the draft. */
  readonly may: boolean;
  /** The tasks that stand first in their list: they have no way up. */
  readonly first: ReadonlySet<string>;
  /** What is being dragged. */
  readonly lifted: ReadonlySet<string>;
  readonly isOpen: (block: string) => boolean;
  readonly turn: (block: string) => void;
  readonly onTask: (key: string, from: HTMLElement) => void;
  readonly onStep: (moved: Movable, to: "top" | "up" | "down") => void;
  /** Opens the menu of the steps at this handle. */
  readonly onMenu: (at: HTMLElement, moved: Movable) => void;
  /** There in the queue, and not in a draft. */
  readonly board?: OnBoard;
}

/** A task or a feature, as it is moved. */
export interface Movable {
  readonly keys: readonly string[];
  readonly name: string;
  /** What its handle is found by, once it stands elsewhere. */
  readonly grip: string;
}

/** The handle: dragged, pressed for the menu, and with Alt and an arrow a step up or down. */
export function Grip(props: { readonly of: Movable; readonly draft: InDraft }) {
  const { of, draft } = props;
  const { keys, name, grip } = of;
  if (!draft.may || keys.length === 0)
    return <span className="ofs-draft-grip" aria-hidden="true" />;
  const step = (event: KeyboardEvent) => {
    if (!event.altKey) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    draft.onStep(of, event.key === "ArrowUp" ? "up" : "down");
  };
  return (
    <button
      type="button"
      className="ofs-draft-grip"
      data-grip={grip}
      aria-label={`Move ${name}`}
      aria-haspopup="menu"
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
      onKeyDown={step}
      onClick={({ currentTarget }) => draft.onMenu(currentTarget, of)}
    >
      <Icon name="grip" />
    </button>
  );
}

export function ToTop(props: {
  readonly of: Movable;
  readonly draft: InDraft;
}) {
  const { of, draft } = props;
  const { keys, name } = of;
  const [first] = keys;
  if (!draft.may || first === undefined || draft.first.has(first))
    return <span className="ofs-draft-top" />;
  return (
    <button
      type="button"
      className="ofs-draft-top"
      data-still
      aria-label={`Move ${name} to the top`}
      title="Move to top"
      onClick={() => draft.onStep(of, "top")}
    >
      <Icon name="top" />
    </button>
  );
}

const railsOf = (rails: readonly Rail[]) =>
  rails.map((rail, at) => ({ rail, id: `rail ${at}` }));

/** The line under a task's name: what an agent does, what is missing, what else it waits for. */
export function Under(props: {
  readonly task: QueuedTask;
  /** What it waits for that no line says. */
  readonly after: QueuedTask["waitsFor"];
  readonly draft: InDraft;
}) {
  const { task, draft } = props;
  const { board } = draft;
  // In the queue what has landed holds nothing up any more.
  const after =
    board === undefined
      ? props.after
      : props.after.filter(({ landed, dropped }) => !landed && !dropped);
  const { editing = false, needsDetails, removed = false } = task;
  const words: ReactNode =
    board !== undefined ? (
      board.words(task)
    ) : editing ? (
      <span className="ofs-drafts-live">Agent editing</span>
    ) : needsDetails ? (
      <span className="ofs-drafts-warn">Needs details</span>
    ) : undefined;
  if (removed || (words === undefined && after.length === 0)) return null;
  return (
    <span className="ofs-draft-under">
      {words}
      {after.length > 0 && (
        <span className="ofs-draft-after">
          <span>After</span>
          {after.map(({ key, title = key, landed }) => (
            <TaskChip
              key={key}
              task={draft.byKey.get(key)}
              name={title}
              landed={landed}
              mark={markIn(draft, key)}
              onPress={(from) => draft.onTask(key, from)}
            />
          ))}
        </span>
      )}
    </span>
  );
}

function markIn({ byKey, board }: InDraft, key: string): MarkId | undefined {
  const task = byKey.get(key);
  return task === undefined ? undefined : board?.standing(task).mark;
}

/** Said beside a row that is lit, as its colour says it. */
export const LitWords = ({ of }: { readonly of: Lit | undefined }) => {
  const words = of === undefined ? undefined : LIT_WORDS[of];
  return words === undefined ? null : (
    <span className="kit-spoken">{words}</span>
  );
};

/** What the queue says of a row: where it is, how it is connected, and how it stands. */
function onBoardOf(board: OnBoard | undefined, { task, under }: Row) {
  if (board === undefined) return {};
  const lit = board.lit(task.key);
  const isUnder = lit !== undefined && under !== undefined;
  return {
    lit,
    standing: board.standing(task),
    attributes: {
      ...board.row(task.key),
      "data-lit": lit,
      "data-under-lit":
        (isUnder && board.lit(under.key) !== undefined) || undefined,
    },
  };
}

/** The mark of a task, with the lines that begin at it or pass behind it. */
function RowMark(props: {
  readonly row: Row;
  readonly standing: ReturnType<OnBoard["standing"]> | undefined;
}) {
  const { row, standing } = props;
  return (
    <span
      className="ofs-draft-mark"
      data-leads={row.leads || undefined}
      data-passes={row.passes || undefined}
      title={standing?.says}
    >
      <Mark of={standing?.mark ?? markOf(row.task)} says={standing?.says} />
    </span>
  );
}

function TaskRow(props: { readonly row: Row; readonly draft: InDraft }) {
  const { row, draft } = props;
  const { task, under, rails } = row;
  const { key, title, removed = false, news, needsDetails } = task;
  const keys = removed ? [] : [key];
  const of = { keys, name: title, grip: `task ${key}` };
  const { board } = draft;
  const { attributes, lit, standing } = onBoardOf(board, row);
  return (
    <li
      className="ofs-draft-row"
      {...attributes}
      data-lift={keys.join("\n")}
      data-name={title}
      data-removed={removed || undefined}
      data-lifted={draft.lifted.has(key) || undefined}
    >
      <Grip of={of} draft={draft} />
      {railsOf(rails).map(({ rail, id }) => (
        <span key={id} className="ofs-draft-rail" data-rail={rail} />
      ))}
      <RowMark row={row} standing={standing} />
      <div className="ofs-draft-said">
        <div className="ofs-draft-words">
          <button
            type="button"
            className="ofs-draft-title"
            data-opens={key}
            onClick={({ currentTarget }) => draft.onTask(key, currentTarget)}
          >
            {title}
            {under !== undefined && (
              <span className="kit-spoken">, after {under.title}</span>
            )}
          </button>
          <LitWords of={lit} />
          <Under task={task} after={row.after} draft={draft} />
        </div>
        {board === undefined && !needsDetails && !removed && (
          <span className="ofs-draft-details">{detailText(task)}</span>
        )}
      </div>
      {news !== undefined && <NewsPill of={news} />}
      {board === undefined ? (
        <ToTop of={of} draft={draft} />
      ) : (
        board.end(of, task)
      )}
    </li>
  );
}

export function Feature(props: {
  readonly block: Block;
  readonly draft: InDraft;
}) {
  const { block, draft } = props;
  const { board } = draft;
  const { id, feature, tasks } = block;
  const open = draft.isOpen(id);
  const live = tasks.filter(({ removed }) => removed !== true);
  const shown = live.map(({ key }) => key);
  const keys = block.moves ?? shown;
  const of = { keys, name: feature, grip: `feature ${keys[0]}` };
  const news = tasks.filter((task: QueuedTask) => task.news !== undefined);
  return (
    // A group and no landmark: a feature may be in two lanes.
    <div
      role="group"
      className="ofs-draft-feature"
      aria-label={feature}
      data-feature={id}
      data-open={open}
      data-lift={keys.join("\n")}
      data-shown={shown.join("\n")}
      data-name={feature}
      data-lifted={
        (keys.length > 0 && keys.every((key) => draft.lifted.has(key))) ||
        undefined
      }
    >
      <div className="ofs-draft-feature-head">
        <Grip of={of} draft={draft} />
        <button
          type="button"
          className="ofs-draft-fold"
          aria-expanded={open}
          onClick={() => draft.turn(id)}
        >
          <Chevron />
          <span>{feature}</span>
          <span className="ofs-draft-count">{numberText(live.length)}</span>
          {!open && news.length > 0 && (
            <span className="ofs-draft-more">
              +{countText(news.length, "change")}
            </span>
          )}
        </button>
        {board === undefined ? (
          <ToTop of={of} draft={draft} />
        ) : (
          board.end(of, undefined)
        )}
      </div>
      {open && (
        <ol aria-label={feature}>
          {rowsOf(tasks).map((row) => (
            <TaskRow key={row.task.key} row={row} draft={draft} />
          ))}
        </ol>
      )}
    </div>
  );
}
