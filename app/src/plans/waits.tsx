/** What a task waits for, on its row in a plan and in the queue. */
import type { Folds } from "./folds.ts";
import { Mark } from "./plan-parts.tsx";
import type { Place } from "./places.ts";
import type { TaskData } from "./reads.ts";

/** What every row needs beside its own data. */
export interface Around {
  readonly factory: string;
  readonly folds: Folds;
  /** The tasks of every plan by their key: one may wait for a task of another plan. */
  readonly byKey: ReadonlyMap<string, TaskData>;
  /** Where the reader was brought last. */
  readonly marked: Place | undefined;
  /** Opens what a task is in, at one of its places, and brings the reader there. */
  readonly show: (place: Place) => void;
  /** Opens a task the queue holds in its window. */
  readonly read: (key: string, from: HTMLElement) => void;
  /** Whether the queue holds the task, so that there is a window of it. */
  readonly holds: (key: string) => boolean;
  /** The tasks a commit has just brought. */
  readonly fresh: ReadonlySet<string>;
}

/** The first by its name, and how many more, which open under the row. */
export function Waits(props: {
  readonly around: Around;
  readonly keys: readonly string[];
  readonly fold: string;
}) {
  const { around, keys, fold } = props;
  const [first = "", ...more] = keys;
  const name = around.byKey.get(first)?.title ?? first;
  return (
    <>
      <span className="ofs-plans-after" title={name}>
        After {name}
      </span>
      {more.length > 0 && (
        <button
          type="button"
          className="ofs-plans-more"
          aria-expanded={around.folds.isOpen(fold)}
          aria-label={`${more.length} more`}
          onClick={() => around.folds.turn(fold)}
        >
          +{more.length}
        </button>
      )}
    </>
  );
}

/** All of them, each with its state, once a person opened them. */
export function WaitList(props: {
  readonly around: Around;
  readonly keys: readonly string[];
  readonly fold: string;
}) {
  const { around, keys, fold } = props;
  if (keys.length < 2 || !around.folds.isOpen(fold)) return null;
  return (
    <ul className="ofs-plans-waits">
      {keys.map((key) => {
        const task = around.byKey.get(key);
        return (
          <li key={key}>
            {task !== undefined && <Mark of={task.state} />}
            <span>{task?.title ?? key}</span>
          </li>
        );
      })}
    </ul>
  );
}
