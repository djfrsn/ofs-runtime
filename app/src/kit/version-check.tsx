/**
 * A released version that a person tries: its tasks, a row each with one line of what to do, and a
 * button on each that says something is wrong and opens a note. What finishes the whole stands at
 * its foot. And the card of a version among what waits, which leads to that.
 */
import { type ReactNode, useEffect, useId } from "react";
import { Button } from "./button.tsx";
import { useDraft } from "./draft.ts";
import { describedBy, FieldNote } from "./field.tsx";
import { timeText } from "./format.ts";
import { waitingText } from "./open-gates.tsx";
import { StatusPill } from "./pill.tsx";
import { addressOf, type Place } from "./place.ts";
import { StateMark } from "./state-mark.tsx";
import { type Titled, TitleLink } from "./title.tsx";
import "./open-gates.css";
import "./version-check.css";

/** `4 tasks`, `1 task`. */
const tasksText = (count: number) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? "task" : "tasks"}`;

export interface CheckedTask extends Titled {
  readonly id: string;
  readonly to: Place;
  /** One line of what to open or do. */
  readonly try?: string | undefined;
  /** Its button is pressed: the note is shown. */
  readonly wrong: boolean;
  readonly note: string;
  /** Names the draft of the note. */
  readonly keep: string;
  /** What is wrong with the note, once the whole was to be sent. */
  readonly error?: string | undefined;
  /** Another number than before puts the focus in the note; none leaves it where it is. */
  readonly focus?: number | undefined;
}

function Note(props: {
  readonly task: CheckedTask;
  readonly onNote: (note: string) => void;
}) {
  const { task, onNote } = props;
  const { error, focus } = task;
  const id = useId();
  const { ref, onChange } = useDraft<HTMLTextAreaElement>(task.keep, (event) =>
    onNote(event.target.value),
  );
  useEffect(() => {
    if (focus !== undefined) ref.current?.focus();
  }, [focus, ref]);
  return (
    <div className="ofs-version-note">
      <textarea
        ref={ref}
        className="kit-input"
        aria-label={`What is wrong with: ${task.text}`}
        placeholder="What is wrong?"
        value={task.note}
        onChange={onChange}
        {...describedBy(id, { error })}
      />
      {error !== undefined && (
        <FieldNote id={id} hint={undefined} error={error} />
      )}
    </div>
  );
}

function TaskRow(props: {
  readonly task: CheckedTask;
  readonly onWrong: (wrong: boolean) => void;
  readonly onNote: (note: string) => void;
}) {
  const { task, onWrong, onNote } = props;
  return (
    <li className="ofs-version-task">
      <div className="ofs-version-line">
        <StateMark state={task.wrong ? "fail" : "none"} row />
        <span className="ofs-version-words">
          <TitleLink
            of={task}
            className="ofs-version-title kit-ringed"
            href={addressOf(task.to)}
          />
          {task.try !== undefined && (
            <span className="ofs-version-try">{task.try}</span>
          )}
        </span>
        <Button
          size="row"
          aria-pressed={task.wrong}
          onClick={() => onWrong(!task.wrong)}
        >
          Something is wrong
          <span className="kit-spoken">: {task.text}</span>
        </Button>
      </div>
      {task.wrong && <Note task={task} onNote={onNote} />}
    </li>
  );
}

/** The version whole. `children` stand at its foot: the button, and what became of a press. */
export function VersionCheck(props: {
  readonly version: string;
  /** How far all of its tasks are. */
  readonly state: string;
  readonly tasks: readonly CheckedTask[];
  readonly onWrong: (task: string, wrong: boolean) => void;
  readonly onNote: (task: string, note: string) => void;
  readonly children: ReactNode;
}) {
  const { version, state, tasks, onWrong, onNote } = props;
  const id = useId();
  return (
    <section className="ofs-version" aria-labelledby={id}>
      <div className="ofs-version-head">
        <h1 id={id} className="ofs-version-name">
          {version}
        </h1>
        <StatusPill state="ok" word={state} />
        <span className="ofs-version-count">{tasksText(tasks.length)}</span>
      </div>
      <ul className="ofs-version-tasks" aria-label={`Tasks of ${version}`}>
        {tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            onWrong={(wrong) => onWrong(task.id, wrong)}
            onNote={(note) => onNote(task.id, note)}
          />
        ))}
      </ul>
      <div className="ofs-version-foot">{props.children}</div>
    </section>
  );
}

export interface WaitingVersion {
  readonly id: string;
  readonly version: string;
  readonly to: Place;
  readonly tasks: number;
  /** When it was released. */
  readonly at: string;
}

/** The versions that wait on a person, a card each, which leads to the version. */
export const WaitingVersions = (props: {
  readonly label: string;
  readonly versions: readonly WaitingVersion[];
  readonly now: string;
}) => (
  <ul className="ofs-waits" aria-label={props.label}>
    {props.versions.map(({ id, version, to, tasks, at }) => (
      <li key={id}>
        <a className="ofs-waits-one" href={addressOf(to)}>
          <span className="ofs-waits-mark" aria-hidden="true" />
          <span className="ofs-waits-main">
            <span className="ofs-waits-head">
              <span className="ofs-waits-name">{version}</span>
            </span>
            <span className="ofs-waits-about">
              {tasksText(tasks)} to try ·{" "}
              <time dateTime={at} title={timeText(at)}>
                {waitingText(at, props.now)}
              </time>
            </span>
          </span>
          <span className="ofs-waits-go">
            Try it<span className="kit-spoken">: {version}</span>
          </span>
        </a>
      </li>
    ))}
  </ul>
);
