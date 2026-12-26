/**
 * The queue over the plans: a lane for each line of work, with what needs the person, what runs, and
 * what comes next in the written order. It reads and changes nothing.
 */
import { numberText } from "../kit/format.ts";
import { taskAddress } from "../shell/address.ts";
import { type Lane, shownOf } from "./lanes.ts";
import { Chevron, Jump, Mark, PauseLine, Unread } from "./plan-parts.tsx";
import { rowOf } from "./places.ts";
import type { PlansData, TaskData } from "./reads.ts";
import { type Around, WaitList, Waits } from "./waits.tsx";
import "./plans.css";

/** The line under a task's name. A word that only repeats its mark is not read twice. */
function Standing(props: {
  readonly around: Around;
  readonly task: TaskData;
  readonly fold: string;
}) {
  const { around, task, fold } = props;
  const { state, on, holdsUp = 0, waitsFor = [] } = task;
  switch (state) {
    case "person":
      return (
        <>
          <b aria-hidden="true">Needs you</b>
          {holdsUp > 0 && <span>Holds up {numberText(holdsUp)}</span>}
        </>
      );
    case "running":
      return <b>Local machine</b>;
    case "paused":
      return <span aria-hidden="true">Paused</span>;
    case "away":
      return <span>On {on}</span>;
    case "waiting":
      return <Waits around={around} keys={waitsFor} fold={fold} />;
    default:
      return <span>Ready</span>;
  }
}

function Row(props: { readonly around: Around; readonly task: TaskData }) {
  const { around, task } = props;
  const { key, title, state, waitsFor = [] } = task;
  const fold = `queue waits ${key}`;
  const toPlan = () => around.show({ at: "plan", key });
  return (
    <li
      className="ofs-plans-next"
      data-mark={state}
      {...rowOf({ at: "queue", key }, around.marked, around.fresh.has(key))}
    >
      <Mark of={state} />
      <div className="ofs-plans-next-body">
        {task.task === undefined ? (
          <button
            type="button"
            className="ofs-plans-next-to"
            data-opens={key}
            onClick={({ currentTarget }) => {
              if (around.holds(key)) around.read(key, currentTarget);
              else toPlan();
            }}
          >
            {title}
          </button>
        ) : (
          <a
            className="ofs-plans-next-to"
            href={taskAddress(around.factory, task.task.id)}
          >
            {title}
          </a>
        )}
        <span className="ofs-plans-standing">
          <Standing around={around} task={task} fold={fold} />
        </span>
        <WaitList around={around} keys={waitsFor} fold={fold} />
      </div>
      <Jump to="plan" label={`Show ${title} in the plan`} onPress={toPlan} />
    </li>
  );
}

function LaneRows(props: { readonly around: Around; readonly lane: Lane }) {
  const { around, lane } = props;
  const { id, name, tasks } = lane;
  const open = around.folds.isOpen(id);
  const { acts, next, more } = shownOf(lane, open);
  const row = (task: TaskData) => (
    <Row key={task.key} around={around} task={task} />
  );
  return (
    <li className="ofs-plans-lane">
      <h3>
        <span title={name}>{name}</span>
        {tasks.length > 0 && <span>{numberText(tasks.length)}</span>}
      </h3>
      {tasks.length === 0 && (
        <p className="ofs-plans-lane-empty">Nothing queued</p>
      )}
      {acts.length > 0 && (
        <ol className="ofs-plans-acts" aria-label={`${name}, now`}>
          {acts.map(row)}
        </ol>
      )}
      {next.length > 0 && <ol aria-label={`${name}, next`}>{next.map(row)}</ol>}
      {more > 0 && (
        <button
          type="button"
          className="ofs-plans-lane-more"
          aria-expanded={open}
          onClick={() => around.folds.turn(id)}
        >
          <Chevron />
          {open ? "Show fewer" : `${numberText(more)} more`}
        </button>
      )}
    </li>
  );
}

/** The most lanes beside each other that have a width of their own. */
const WIDEST = 4;

export function Queue(props: {
  readonly around: Around;
  readonly data: PlansData;
  readonly lanes: readonly Lane[];
}) {
  const { around, data, lanes } = props;
  const { queue, queueUnread: unread } = data;
  if (unread === undefined && lanes.length === 0) return null;
  return (
    <section className="ofs-plans-queue" aria-label="Queue">
      <div className="ofs-plans-queue-head">
        <h2>Queue</h2>
        {queue?.runnerStopped && (
          <span className="ofs-plans-stopped">
            <PauseLine />
            Runner stopped
          </span>
        )}
      </div>
      {unread === undefined ? (
        <div className="ofs-plans-lanes">
          <ul data-lanes={Math.min(lanes.length, WIDEST)}>
            {lanes.map((lane) => (
              <LaneRows key={lane.id} around={around} lane={lane} />
            ))}
          </ul>
        </div>
      ) : (
        <Unread file={unread.file}>
          {unread.line !== undefined && `Line ${unread.line}: `}
          {unread.key !== undefined && (
            <>
              <code>{unread.key}</code>{" "}
            </>
          )}
          {unread.reason}
        </Unread>
      )}
    </section>
  );
}
