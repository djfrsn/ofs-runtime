/**
 * A task that has not started, in full, in a large window over the page: its request and criteria as
 * they were written, what belongs to it, and its documents. It opens from a draft and from the tab
 * Plans. What an agent changes meanwhile shows at once, closes nothing and moves nothing that is
 * read. It has no field: agents write tasks.
 */
import { type RefObject, useRef, useState } from "react";
import { BigWindow, BigWindowTitle } from "../kit/big-window.tsx";
import { Button, IconButton } from "../kit/button.tsx";
import { Copied, useCopied } from "../kit/copied.tsx";
import { numberText } from "../kit/format.ts";
import { Icon } from "../kit/icon.tsx";
import { Tooltip } from "../kit/tooltip.tsx";
import {
  byKeyOf,
  draftOf,
  NO_FEATURE,
  standsIn,
  type TasksByKey,
} from "./draft-model.ts";
import { NewsPill } from "./news.tsx";
import { NEXT, PROMPTS } from "./prompts.ts";
import type { QueueActs } from "./queue-acts.ts";
import {
  type QueueData,
  type QueuedTask,
  queuedDocumentPath,
} from "./queue-reads.ts";
import { QueuedDocument } from "./queued-document.tsx";
import { useReading } from "./reading.ts";
import { OtherChanges } from "./task-changes.tsx";
import { TaskAside } from "./task-aside.tsx";
import { TaskText } from "./task-text.tsx";
import "./drafts.css";
import "./task-window.css";

/** Where a task of the queue was opened from: what gets the focus back. */
export interface Opened {
  readonly key: string;
  readonly from: HTMLElement;
}

/** The task that is open, and the rows it can be opened from: each has `data-opens` with its key. */
export function useOpened(root: RefObject<HTMLElement | null>) {
  const [opened, open] = useState<Opened>();
  const last = useRef<Opened>(undefined);
  const first = useRef<string>(undefined);
  return {
    opened,
    open: (key: string, from: HTMLElement) => {
      first.current = key;
      last.current = { key, from };
      open(last.current);
    },
    /** Shows another task in the same window. */
    show: (key: string) =>
      open((now) => {
        if (now === undefined) return now;
        last.current = { ...now, key };
        return last.current;
      }),
    close: () => open(undefined),
    /** The row of the task that was read last; where it is not drawn, the one that was pressed. */
    backTo: (): HTMLElement | null => {
      if (last.current === undefined) return null;
      const { key, from } = last.current;
      // A task can have two rows on the page.
      if (key === first.current && from.isConnected) return from;
      const rows =
        root.current?.querySelectorAll<HTMLElement>("[data-opens]") ?? [];
      const row = [...rows].find(({ dataset }) => dataset["opens"] === key);
      return row ?? (from.isConnected ? from : root.current);
    },
  };
}

export type OpenedTask = ReturnType<typeof useOpened>;

/** The states of a task that was begun. */
const BEGUN: ReadonlyMap<QueuedTask["state"], string> = new Map([
  ["started", "Started"],
  ["landed", "Landed"],
  ["failed", "Failed"],
  ["cancelled", "Cancelled"],
]);

/** The words beside the title: how the task stands. */
function Standing({ task }: { readonly task: QueuedTask }) {
  const { editing, news, needsDetails, paused, state, removed } = task;
  const begun = BEGUN.get(state);
  if (begun !== undefined) return <span>{begun}</span>;
  if (removed === true || state === "dropped") return <NewsPill of="removed" />;
  return (
    <>
      {news !== undefined && <NewsPill of={news} />}
      {editing === true && (
        <span className="ofs-drafts-live">Agent editing</span>
      )}
      {needsDetails && editing !== true && (
        <span className="ofs-drafts-warn">Needs details</span>
      )}
      {paused && <span>Paused</span>}
    </>
  );
}

/** What its details rest on has changed since they were saved. It starts all the same, and is told. */
function CheckAgain(props: {
  readonly task: QueuedTask;
  readonly acts: QueueActs;
}) {
  const { task, acts } = props;
  const { key, checkAgain: reasons = [] } = task;
  if (reasons.length === 0) return null;
  return (
    <section className="ofs-task-check">
      <h3>Check again</h3>
      <ul>
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      {acts.may === true && (
        <Button
          size="small"
          onClick={() => void acts.act({ act: "looked-at", key })}
        >
          Looked at
        </Button>
      )}
    </section>
  );
}

const Bare = (props: {
  readonly editing: boolean;
  /** It can still be written: it has not begun, and was not removed. */
  readonly can: boolean;
  readonly onAsk: (at: HTMLElement) => void;
}) => (
  <div className="ofs-task-bare">
    <p>
      {props.editing
        ? "The agent is writing the details"
        : "The request or the acceptance criteria are not written yet"}
    </p>
    {props.can && !props.editing && (
      <Button
        size="small"
        onClick={({ currentTarget }) => props.onAsk(currentTarget)}
      >
        <Icon name="copy" size="small" />
        Ask agent to write them
      </Button>
    )}
  </div>
);

/** Says that the text was changed under the reader, to who does not see it change. */
function useChanged({ key, editedAt }: QueuedTask) {
  const [seen, see] = useState({ key, editedAt, times: 0 });
  if (seen.key !== key || seen.editedAt !== editedAt)
    see({ key, editedAt, times: seen.key === key ? seen.times + 1 : 0 });
  return seen.times;
}

interface Reading {
  readonly document: string | undefined;
  /** How far the task was read when the document was opened. */
  readonly top: number;
}

function Contents(props: {
  readonly factory: string;
  readonly queue: QueueData;
  readonly byKey: TasksByKey;
  readonly task: QueuedTask;
  /** The queue no longer has it: this is what it said last. */
  readonly gone: boolean;
  readonly reading: Reading;
  readonly read: (reading: Reading) => void;
  readonly acts: QueueActs;
  readonly onTask: (key: string) => void;
  readonly onClose: () => void;
}) {
  const { factory, queue, byKey, task, gone, reading, read, acts } = props;
  const text = useRef<HTMLDivElement>(null);
  const { came, copy, close } = useCopied();
  const { key, title, documents, was, removed = false, needsDetails } = task;
  const document = documents.find(({ name }) => name === reading.document);
  useReading(text, `${key} ${document?.name ?? ""}`, reading.top);
  const changes = useChanged(task);
  const draft = queue.drafts.find(({ id }) => id === draftOf(queue, key));
  const ask = (at: HTMLElement) => {
    const named = {
      factory: queue.factory.name,
      key,
      title,
      draft: draft?.name,
    };
    copy({
      at,
      text: needsDetails ? PROMPTS.writeTask(named) : PROMPTS.changeTask(named),
      next: needsDetails ? NEXT.add : NEXT.change,
    });
  };
  const remove = async () => {
    const done = await acts.act({ act: "drop", key });
    if (done === undefined) return;
    props.onClose();
    acts.say(done, { title: `Removed ${title}`, word: draft?.name ?? "Queue" });
  };
  if (document !== undefined)
    return (
      <div ref={text} className="ofs-task-document" data-kind={document.kind}>
        <BigWindowTitle>{document.name}</BigWindowTitle>
        <QueuedDocument
          key={`${key} ${document.name}`}
          path={queuedDocumentPath(factory, key, document)}
          document={document}
        />
      </div>
    );
  return (
    <div ref={text} className="ofs-task">
      <div className="ofs-task-title" data-removed={removed || undefined}>
        <BigWindowTitle>{title}</BigWindowTitle>
        {gone ? <span>No longer in the queue</span> : <Standing task={task} />}
      </div>
      <span role="status" className="kit-spoken">
        {changes > 0 && `This task was changed, ${changes}`}
      </span>
      <div className="ofs-task-columns">
        <div className="ofs-task-main">
          {!gone && <CheckAgain task={task} acts={acts} />}
          {was !== undefined && <OtherChanges task={task} was={was} />}
          <TaskText
            task={task}
            bare={
              <Bare
                editing={task.editing === true}
                can={
                  !gone &&
                  !removed &&
                  (task.state === "draft" || task.state === "queued")
                }
                onAsk={ask}
              />
            }
          />
        </div>
        {!gone && (
          <TaskAside
            factory={factory}
            task={task}
            byKey={byKey}
            now={queue.now}
            may={acts.may === true}
            acts={{
              onAsk: ask,
              onRemove: () => void remove(),
              onRestore: () => void acts.act({ act: "restore", key }),
            }}
            onDocument={({ name }) =>
              read({
                document: name,
                top: text.current?.parentElement?.scrollTop ?? 0,
              })
            }
            onTask={props.onTask}
          />
        )}
      </div>
      <Copied came={came} onClose={close} />
    </div>
  );
}

const AT_START: Reading = { document: undefined, top: 0 };

/** The arrows to the tasks beside this one. At the end of the list one is off, and keeps the focus. */
function Arrows(props: {
  readonly keys: readonly string[];
  readonly at: number;
  readonly onTask: (key: string) => void;
}) {
  const { keys, at, onTask } = props;
  const arrow = (label: string, icon: "higher" | "open", key?: string) => (
    <Tooltip text={label}>
      <IconButton
        label={label}
        icon={<Icon name={icon} />}
        aria-disabled={key === undefined}
        onClick={() => {
          if (key !== undefined) onTask(key);
        }}
      />
    </Tooltip>
  );
  return (
    <>
      <span className="ofs-task-place">
        {numberText(at + 1)} of {numberText(keys.length)}
      </span>
      {arrow("Previous task", "higher", keys[at - 1])}
      {arrow("Next task", "open", keys[at + 1])}
      <span className="ofs-task-divider" />
    </>
  );
}

export function TaskWindow(props: {
  readonly factory: string;
  readonly queue: QueueData;
  readonly of: OpenedTask;
  readonly acts: QueueActs;
}) {
  const { factory, queue, of, acts } = props;
  const { opened, show, close, backTo } = of;
  const body = useRef<HTMLDivElement>(null);
  const [reading, read] = useState(AT_START);
  const byKey = byKeyOf(queue);
  const found = opened === undefined ? undefined : byKey.get(opened.key);
  // What it said last stays: while the window fades, and when the queue no longer has the task.
  const [last, keep] = useState(found);
  if (found !== undefined && found !== last) {
    keep(found);
    if (found.key !== last?.key) read(AT_START);
  }
  const task = found ?? last;
  if (task === undefined) return null;
  const { name, keys } = standsIn(queue, task);
  const onTask = (key: string) => {
    // The arrow that was pressed is there for the next task too; a name that was pressed is not.
    if (!body.current?.contains(document.activeElement)) return show(key);
    body.current.focus();
    show(key);
  };
  const back = () => {
    const from = reading.document;
    read({ ...reading, document: undefined });
    // Drawn before the next frame, so its button is there then.
    requestAnimationFrame(() => {
      const buttons =
        body.current?.querySelectorAll<HTMLElement>("[data-document]") ?? [];
      [...buttons]
        .find(({ dataset }) => dataset["document"] === from)
        ?.focus({ preventScroll: true });
    });
  };
  const inDocument = task.documents.some(
    (one) => one.name === reading.document,
  );
  const at = keys.indexOf(task.key);
  return (
    <BigWindow
      open={opened !== undefined}
      onClose={() => {
        close();
        read(AT_START);
      }}
      body={body}
      backTo={backTo}
      head={
        inDocument ? (
          <button type="button" className="ofs-drafts-back" onClick={back}>
            <Icon name="previous" size="small" />
            <span>{task.title}</span>
          </button>
        ) : (
          <span className="ofs-task-where">
            {name}
            <i>/</i>
            {task.feature ?? NO_FEATURE}
          </span>
        )
      }
      controls={
        !inDocument && at >= 0 && <Arrows keys={keys} at={at} onTask={onTask} />
      }
    >
      <Contents
        factory={factory}
        queue={queue}
        byKey={byKey}
        task={task}
        gone={opened !== undefined && found === undefined}
        reading={reading}
        read={read}
        acts={acts}
        onTask={onTask}
        onClose={close}
      />
    </BigWindow>
  );
}
