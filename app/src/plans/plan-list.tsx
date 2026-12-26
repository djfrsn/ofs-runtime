/** The queue, and every plan of a factory in order, the current one open. The window of a task opens over it. */
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useMemo,
  useSyncExternalStore,
} from "react";
import { Command } from "../kit/command.tsx";
import { Content, Unavailable } from "../kit/data-state.tsx";
import { numberText } from "../kit/format.ts";
import { addressOf } from "../kit/place.ts";
import { taskAddress } from "../shell/address.ts";
import { useServices } from "../shell/services.ts";
import {
  boardOf,
  foldsOverTask,
  isInUse,
  keysOn,
  openAtFirst,
} from "./board-model.ts";
import { Board } from "./board.tsx";
import { type Folds, groupKey, planKey, useFolds } from "./folds.ts";
import { foldsOver, lanesOf } from "./lanes.ts";
import {
  isDone,
  type MarkId,
  markOfAll,
  planTally,
  type Tally,
  tallyOf,
  tasksOf,
  VERSION_NAMES,
  type Version,
  versionsOf,
} from "./model.ts";
import {
  Bar,
  Chevron,
  Dots,
  Jump,
  Mark,
  Of,
  Progress,
  Unread,
  VersionIcon,
  VersionTag,
} from "./plan-parts.tsx";
import { Loading } from "./plan-loading.tsx";
import { rowOf, usePlaces } from "./places.ts";
import { useQueueActs } from "./queue-acts.ts";
import { useQueue } from "./queue-reads.ts";
import { Queue } from "./queue.tsx";
import {
  type GroupData,
  newIn,
  type PlanData,
  type PlansData,
  type TaskData,
  usePlans,
} from "./reads.ts";
import { TaskWindow, useOpened } from "./task-window.tsx";
import { type Around, WaitList, Waits } from "./waits.tsx";
import "./plans.css";

/** What every row of the list needs beside its own data. */
interface InList extends Around {
  /** The keys in the queue. */
  readonly queued: ReadonlySet<string>;
}

const Pull = ({
  of: { number, url },
}: {
  readonly of: NonNullable<TaskData["pulls"]>[number];
}) => {
  const address =
    url === undefined ? undefined : addressOf({ kind: "outside", url });
  const words = `PR #${number}`;
  if (address === undefined) return <span>{words}</span>;
  return (
    <a href={address} title={address} target="_blank" rel="noopener noreferrer">
      {words}
      <span className="kit-spoken"> (opens in a new tab)</span>
    </a>
  );
};

/** The words at the end of a row; those that only repeat its mark are not read twice. */
const ENDS: ReadonlyMap<MarkId, string> = new Map([
  ["person", "Needs you"],
  ["paused", "Paused"],
  ["dropped", "Dropped"],
]);

function Task(props: {
  readonly around: InList;
  readonly plan: PlanData;
  readonly task: TaskData;
}) {
  const { around, plan, task } = props;
  const { key, title, state, on, waitsFor = [], pulls = [] } = task;
  const words = ENDS.get(state);
  const fold = `waits ${plan.file} ${key}`;
  const end: ReactNode =
    words !== undefined ? (
      <span aria-hidden="true">{words}</span>
    ) : state === "running" ? (
      <span>Local machine</span>
    ) : state === "away" ? (
      <span>On {on}</span>
    ) : waitsFor.length > 0 ? (
      <Waits around={around} keys={waitsFor} fold={fold} />
    ) : pulls.length > 0 ? (
      pulls.map((pull) => <Pull key={pull.number} of={pull} />)
    ) : undefined;
  return (
    <li>
      <div
        className="ofs-plans-task"
        data-mark={state}
        {...rowOf({ at: "plan", key }, around.marked)}
      >
        <Mark of={state} />
        <span className="ofs-plans-task-name">
          {task.task === undefined ? (
            around.holds(key) ? (
              <button
                type="button"
                className="ofs-plans-to"
                data-opens={key}
                onClick={({ currentTarget }) => around.read(key, currentTarget)}
              >
                {title}
              </button>
            ) : (
              <span>{title}</span>
            )
          ) : (
            <a
              className="ofs-plans-to"
              href={taskAddress(around.factory, task.task.id)}
            >
              {title}
            </a>
          )}{" "}
          <code>{key}</code>
        </span>
        {around.queued.has(key) && (
          <Jump
            to="queue"
            label={`Show ${title} in Queue`}
            onPress={() => around.show({ at: "queue", key })}
          />
        )}
        {end !== undefined && <span className="ofs-plans-end">{end}</span>}
      </div>
      <WaitList around={around} keys={waitsFor} fold={fold} />
    </li>
  );
}

const ENDED: ReadonlySet<MarkId> = new Set(["done", "dropped"]);

/** The tasks that ended, as one line that opens, in a group that is not finished. */
function Ended(props: {
  readonly tally: Tally;
  readonly folds: Folds;
  readonly fold: string;
  readonly children: ReactNode;
}) {
  const { tally, folds, fold, children } = props;
  const open = folds.isOpen(fold);
  return (
    <>
      <li>
        <button
          type="button"
          className="ofs-plans-ended"
          aria-expanded={open}
          onClick={() => folds.turn(fold)}
        >
          <Chevron />
          {numberText(tally.done)} done
          {tally.dropped > 0 && ` · ${numberText(tally.dropped)} dropped`}
        </button>
      </li>
      {open && children}
    </>
  );
}

function Group(props: {
  readonly around: InList;
  readonly plan: PlanData;
  readonly group: GroupData;
}) {
  const { around, plan, group } = props;
  const { title = group.group, count, tasks } = group;
  const { folds } = around;
  const key = groupKey(plan, group.group);
  const open = folds.isOpen(key);
  const tally = tallyOf(count, tasks);
  const having = (...marks: readonly MarkId[]) =>
    tasks.filter((task) => marks.includes(task.state));
  const row = (task: TaskData) => (
    <Task key={task.key} around={around} plan={plan} task={task} />
  );
  const ended = tasks.filter((task) => ENDED.has(task.state)).map(row);
  return (
    <li className="ofs-plans-group">
      <button
        type="button"
        className="ofs-plans-group-head"
        aria-expanded={open}
        onClick={() => folds.turn(key)}
      >
        <Chevron />
        <Mark of={markOfAll(tally)} />
        <span className="ofs-plans-title">{title}</span>
        <Dots tally={tally} />
        <Of tally={tally} />
      </button>
      {open && (
        <ul aria-label={title}>
          {isDone(tally) ? (
            ended
          ) : (
            <>
              {ended.length > 0 && (
                <Ended tally={tally} folds={folds} fold={`ended ${key}`}>
                  {ended}
                </Ended>
              )}
              {having("person").map(row)}
              {having("running").map(row)}
              {having("paused").map(row)}
              {having("away", "waiting", "not-started").map(row)}
            </>
          )}
        </ul>
      )}
    </li>
  );
}

/** The last row of an open plan: the one place that says the version in words. */
const Release = ({ version }: { readonly version: Version }) => (
  <p className="ofs-plans-release">
    <VersionIcon kind={version.kind} />
    <b>{VERSION_NAMES[version.kind]}</b> <span>{version.tested}</span>
  </p>
);

function Plan(props: {
  readonly around: InList;
  readonly plan: PlanData;
  readonly place: number;
}) {
  const { around, plan, place } = props;
  const { folds } = around;
  const { goal, paused, groups } = plan;
  const key = planKey(plan);
  const open = folds.isOpen(key);
  const tally = planTally(plan);
  const done = isDone(tally);
  const versions = versionsOf(plan);
  return (
    <li className="ofs-plans-plan" data-done={done || undefined}>
      <button
        type="button"
        className="ofs-plans-head"
        aria-expanded={open}
        onClick={() => folds.turn(key)}
      >
        <Chevron />
        <Mark of={paused === undefined || done ? markOfAll(tally) : "paused"} />
        <span className="ofs-plans-place">{place}</span>
        <span className="ofs-plans-title">{goal}</span>
        {paused === undefined || done ? (
          <Dots tally={tally} />
        ) : (
          // The mark has said it.
          <span className="ofs-plans-paused" aria-hidden="true">
            Paused
          </span>
        )}
        {versions.map((version) => (
          <VersionTag key={version.id} version={version} />
        ))}
        <Bar tally={tally} />
        <Of tally={tally} />
      </button>
      {open && (
        <div className="ofs-plans-body">
          {paused?.why !== undefined && (
            <p className="ofs-plans-note">{paused.why}</p>
          )}
          <ul aria-label={goal}>
            {groups.map((group) => (
              <Group
                key={group.group}
                around={around}
                plan={plan}
                group={group}
              />
            ))}
          </ul>
          {versions.map((version) => (
            <Release key={version.id} version={version} />
          ))}
        </div>
      )}
    </li>
  );
}

const sum = (tallies: readonly Tally[], of: keyof Tally) =>
  tallies.reduce((all, tally) => all + tally[of], 0);

function Summary({ plans }: { readonly plans: readonly PlanData[] }) {
  const each = plans.map((plan) => ({
    file: plan.file,
    tally: planTally(plan),
  }));
  const tallies = each.map(({ tally }) => tally);
  const all: Tally = {
    done: sum(tallies, "done"),
    total: sum(tallies, "total"),
    dropped: sum(tallies, "dropped"),
    running: sum(tallies, "running"),
    person: sum(tallies, "person"),
  };
  return (
    <div className="ofs-plans-sum">
      <b>
        {numberText(all.done)} of {numberText(all.total)} done
      </b>
      <Progress plans={each} />
      <Dots tally={all} />
    </div>
  );
}

/** What must be open for the row of a task to be there: its plan and its group. */
function foldsIn(plans: readonly PlanData[], key: string): string[] {
  const has = ({ tasks }: GroupData) => tasks.some((task) => task.key === key);
  const plan = plans.find(({ groups }) => groups.some(has));
  const group = plan?.groups.find(has);
  return plan === undefined || group === undefined
    ? []
    : [planKey(plan), groupKey(plan, group.group)];
}

/** The tasks the address says a commit has just brought. */
function useFresh(): ReadonlySet<string> {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  return useMemo(() => new Set(newIn(address)), [address]);
}

/** The plans under the queue, with what cannot be read of them. */
function PlanCards(props: {
  readonly data: PlansData;
  readonly around: InList;
}) {
  const { data, around } = props;
  const { unread } = data;
  const plans = data.plans ?? [];
  return (
    <>
      {plans.length > 0 && <Summary plans={plans} />}
      {unread.map(({ file, reason }) => (
        <Unread key={file} file={file}>
          {reason}
        </Unread>
      ))}
      {data.plans !== null && plans.length + unread.length === 0 && (
        <div className="ofs-plans-card">
          <b>No plan yet</b>
        </div>
      )}
      {plans.length > 0 && (
        <ol className="ofs-plans-list" aria-label="Plans">
          {plans.map((plan, at) => (
            <Plan key={plan.file} around={around} plan={plan} place={at + 1} />
          ))}
        </ol>
      )}
    </>
  );
}

function Listing(props: {
  readonly factory: string;
  readonly data: PlansData;
}) {
  const { factory, data } = props;
  const { data: held } = useQueue(factory);
  const acts = useQueueActs(factory);
  const plans = data.plans ?? [];
  const byKey = new Map(plans.flatMap(tasksOf).map((task) => [task.key, task]));
  const { root, marked, go } = usePlaces();
  // The queue the runtime keeps; without one, the order that is kept as a file, which is only read.
  const kept = isInUse(held, data.plans) ? held : undefined;
  const board = kept === undefined ? undefined : boardOf(kept, byKey);
  const lanes = lanesOf(data.queue, byKey);
  const folds = useFolds(plans, board === undefined ? [] : openAtFirst(board));
  const fresh = useFresh();
  const of = useOpened(root);
  const keys = new Set(held?.tasks.map(({ key }) => key));
  const around: InList = {
    factory,
    folds,
    byKey,
    marked,
    show: (place) => {
      const { at, key } = place;
      const inQueue =
        board === undefined ? foldsOver(lanes, key) : foldsOverTask(board, key);
      folds.open(at === "plan" ? foldsIn(plans, key) : inQueue);
      go(place);
    },
    read: of.open,
    holds: (key) => keys.has(key),
    fresh,
    queued: new Set(
      board === undefined
        ? lanes.flatMap(({ tasks }) => tasks.map(({ key }) => key))
        : keysOn(board),
    ),
  };
  const [first] = fresh;
  // Once the first of them is there: the list opens on what was committed.
  const ready = first !== undefined && around.queued.has(first);
  const show = useEffectEvent((key: string) =>
    around.show({ at: "queue", key }),
  );
  // Again only for another commit: a change of the queue does not bring the reader back.
  useEffect(() => {
    if (ready) show(first);
  }, [ready, first]);
  return (
    <div className="ofs-plans" ref={root}>
      {kept !== undefined && board !== undefined ? (
        <Board
          factory={factory}
          queue={kept}
          board={board}
          told={byKey}
          acts={acts}
          folds={folds}
          root={root}
          marked={marked}
          fresh={fresh}
          onTask={of.open}
          onShow={(key) => around.show({ at: "queue", key })}
          runnerStopped={data.queue?.runnerStopped === true}
        />
      ) : (
        <Queue around={around} data={data} lanes={lanes} />
      )}
      <PlanCards data={data} around={around} />
      {held !== undefined && (
        <TaskWindow factory={factory} queue={held} of={of} acts={acts} />
      )}
    </div>
  );
}

export function PlanList({ factory }: { readonly factory: string }) {
  const { data, isError, dataUpdatedAt } = usePlans(factory);
  // Which of the two orders is shown is known once this has answered, or cannot.
  const { isAwaited } = useQueue(factory);
  if (data === undefined || isAwaited)
    return isError ? (
      <Unavailable
        what="The server's answer about the plans cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui" />}
      />
    ) : (
      <Loading />
    );
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Listing key={factory} factory={factory} data={data} />
    </Content>
  );
}
