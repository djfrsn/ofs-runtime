/** Beside the text of a task in its window: what belongs to it, and what can be done with it. */
import type { ReactNode } from "react";
import { Button } from "../kit/button.tsx";
import { Icon } from "../kit/icon.tsx";
import { taskAddress } from "../shell/address.ts";
import { markOf, type TasksByKey } from "./draft-model.ts";
import { editedText } from "./draft-words.tsx";
import type { MarkId } from "./model.ts";
import { Mark } from "./plan-parts.tsx";
import type { DocumentData, QueuedTask } from "./queue-reads.ts";

const Section = (props: {
  readonly title: string;
  readonly children: ReactNode;
}) => (
  <section>
    <h3>{props.title}</h3>
    {props.children}
  </section>
);

/** Another task by its state and its name. One the queue has can be pressed, to be read. */
export function TaskChip(props: {
  readonly task: QueuedTask | undefined;
  /** What it is called where the queue does not have it. */
  readonly name: string;
  readonly landed?: boolean;
  /** How it stands, where the queue alone does not say it. */
  readonly mark?: MarkId | undefined;
  readonly onPress: (from: HTMLElement) => void;
}) {
  const { task, name, landed = false, mark, onPress } = props;
  const words = (
    <>
      <Mark of={landed ? "done" : (mark ?? markOf(task))} />
      <span>{task?.title ?? name}</span>
    </>
  );
  return task === undefined ? (
    <span className="ofs-task-chip">{words}</span>
  ) : (
    <button
      type="button"
      className="ofs-task-chip"
      data-still
      onClick={({ currentTarget }) => onPress(currentTarget)}
    >
      {words}
    </button>
  );
}

const Fact = (props: {
  readonly name: string;
  readonly children: ReactNode;
}) => (
  <div>
    <dt>{props.name}</dt>
    <dd>{props.children}</dd>
  </div>
);

export interface TaskActs {
  readonly onRestore: () => void;
  readonly onRemove: () => void;
  /** Copies the prompt that has an agent change it. */
  readonly onAsk: (at: HTMLElement) => void;
}

function Acts(props: {
  readonly task: QueuedTask;
  readonly acts: TaskActs;
  /** Whether whoever is at the page may change the queue. */
  readonly may: boolean;
}) {
  const { task, acts, may } = props;
  const { state, removed = false, was, needsDetails, editing } = task;
  const waits = state === "draft" || state === "queued";
  // While an agent writes it, it is the agent's.
  if (editing === true || !waits) return null;
  return (
    <div className="ofs-task-acts">
      {may && (removed || was !== undefined) && (
        <Button size="small" onClick={acts.onRestore}>
          {removed ? "Restore task" : "Restore old text"}
        </Button>
      )}
      {!removed && !needsDetails && (
        <Button
          size="small"
          onClick={({ currentTarget }) => acts.onAsk(currentTarget)}
        >
          <Icon name="copy" size="small" />
          Ask agent to change
        </Button>
      )}
      {may && state === "draft" && !removed && (
        <Button size="small" onClick={acts.onRemove}>
          <Icon name="bin" size="small" />
          Remove
        </Button>
      )}
    </div>
  );
}

export function TaskAside(props: {
  readonly factory: string;
  readonly task: QueuedTask;
  readonly byKey: TasksByKey;
  readonly now: string;
  readonly may: boolean;
  readonly acts: TaskActs;
  readonly onDocument: (document: DocumentData) => void;
  readonly onTask: (key: string) => void;
}) {
  const { factory, task, byKey, now, may, acts, onDocument, onTask } = props;
  const { key, state, taskId, documents, waitsFor, branch, editedAt } = task;
  const neededBy = [...byKey.values()].filter(
    (one) => one.after.includes(key) && one.removed !== true,
  );
  return (
    <aside className="ofs-task-aside" aria-label="About this task">
      {documents.length > 0 && (
        <Section title="Documents">
          <ul className="ofs-task-documents">
            {documents.map((one) => (
              <li key={one.name}>
                <button
                  type="button"
                  data-document={one.name}
                  onClick={() => onDocument(one)}
                >
                  <Icon name="file" />
                  <span>{one.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {waitsFor.length > 0 && (
        <Section title="After">
          <ul className="ofs-task-chips">
            {waitsFor.map(({ key: one, title = one, landed }) => (
              <li key={one}>
                <TaskChip
                  task={byKey.get(one)}
                  name={title}
                  landed={landed}
                  onPress={() => onTask(one)}
                />
              </li>
            ))}
          </ul>
        </Section>
      )}
      {neededBy.length > 0 && (
        <Section title="Needed by">
          <ul className="ofs-task-chips">
            {neededBy.map((one) => (
              <li key={one.key}>
                <TaskChip
                  task={one}
                  name={one.key}
                  onPress={() => onTask(one.key)}
                />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <dl>
        {state !== "draft" && <Fact name="Ticket">{key}</Fact>}
        <Fact name="Branch">{branch ?? "Default"}</Fact>
        {editedAt !== undefined && (
          <Fact name="Edited">{editedText(editedAt, now)}</Fact>
        )}
        {taskId !== null && (
          <Fact name="Task">
            <a href={taskAddress(factory, taskId)}>{taskId}</a>
          </Fact>
        )}
      </dl>
      <Acts task={task} acts={acts} may={may} />
    </aside>
  );
}
