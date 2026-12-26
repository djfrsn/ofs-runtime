/** The tasks of a draft under their features: their lines, their marks, and how they are moved. */
import type { KeyboardEvent, ReactNode } from "react";
import { numberText } from "../kit/format.ts";
import { Icon } from "../kit/icon.tsx";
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
import type { QueuedTask, StepData } from "./queue-reads.ts";
import { countText } from "./queue-acts.ts";
import { TaskChip } from "./task-aside.tsx";
import "./drafts.css";

export type Step = StepData["to"];

/** What every row needs beside its own data. */
export interface InDraft {
  readonly byKey: TasksByKey;
  /** Whether the reader may change the draft. */
  readonly may: boolean;
  /** The task that stands first: it has no way up. */
  readonly first: string | undefined;
  /** What is being dragged. */
  readonly lifted: ReadonlySet<string>;
  readonly isOpen: (block: string) => boolean;
  readonly turn: (block: string) => void;
  readonly onTask: (key: string, from: HTMLElement) => void;
  readonly onStep: (moved: Movable, to: Step) => void;
  /** Opens the menu of the steps at this handle. */
  readonly onMenu: (at: HTMLElement, moved: Movable) => void;
}

/** A task or a feature, as it is moved. */
export interface Movable {
  readonly keys: readonly string[];
  readonly name: string;
  /** What its handle is found by, once it stands elsewhere. */
  readonly grip: string;
}

/** The handle: dragged, pressed for the menu, and with Alt and an arrow a step up or down. */
function Grip(props: { readonly of: Movable; readonly draft: InDraft }) {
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

function ToTop(props: { readonly of: Movable; readonly draft: InDraft }) {
  const { of, draft } = props;
  const { keys, name } = of;
  const [first] = keys;
  if (!draft.may || first === undefined || first === draft.first)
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
function Under(props: { readonly row: Row; readonly draft: InDraft }) {
  const { row, draft } = props;
  const { task, after } = row;
  const { editing = false, needsDetails, removed = false } = task;
  const words: ReactNode = editing ? (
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
              onPress={(from) => draft.onTask(key, from)}
            />
          ))}
        </span>
      )}
    </span>
  );
}

function TaskRow(props: { readonly row: Row; readonly draft: InDraft }) {
  const { row, draft } = props;
  const { task, under, rails, leads, passes } = row;
  const { key, title, removed = false, news, needsDetails } = task;
  const keys = removed ? [] : [key];
  const of = { keys, name: title, grip: `task ${key}` };
  return (
    <li
      className="ofs-draft-row"
      data-lift={keys.join("\n")}
      data-name={title}
      data-removed={removed || undefined}
      data-lifted={draft.lifted.has(key) || undefined}
    >
      <Grip of={of} draft={draft} />
      {railsOf(rails).map(({ rail, id }) => (
        <span key={id} className="ofs-draft-rail" data-rail={rail} />
      ))}
      <span
        className="ofs-draft-mark"
        data-leads={leads || undefined}
        data-passes={passes || undefined}
      >
        <Mark of={markOf(task)} />
      </span>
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
          <Under row={row} draft={draft} />
        </div>
        {!needsDetails && !removed && (
          <span className="ofs-draft-details">{detailText(task)}</span>
        )}
      </div>
      {news !== undefined && <NewsPill of={news} />}
      <ToTop of={of} draft={draft} />
    </li>
  );
}

export function Feature(props: {
  readonly block: Block;
  readonly draft: InDraft;
}) {
  const { block, draft } = props;
  const { id, feature, tasks } = block;
  const open = draft.isOpen(id);
  const live = tasks.filter(({ removed }) => removed !== true);
  const keys = live.map(({ key }) => key);
  const of = { keys, name: feature, grip: `feature ${keys[0]}` };
  const news = tasks.filter((task: QueuedTask) => task.news !== undefined);
  return (
    <section
      className="ofs-draft-feature"
      aria-label={feature}
      data-feature={id}
      data-open={open}
      data-lift={keys.join("\n")}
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
        <ToTop of={of} draft={draft} />
      </div>
      {open && (
        <ol aria-label={feature}>
          {rowsOf(tasks).map((row) => (
            <TaskRow key={row.task.key} row={row} draft={draft} />
          ))}
        </ol>
      )}
    </section>
  );
}
