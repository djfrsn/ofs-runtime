/** Every plan of a factory in order, the current one open. It reads and changes nothing. */
import type { ReactNode } from "react";
import { Command } from "../kit/command.tsx";
import { Content, Unavailable } from "../kit/data-state.tsx";
import { numberText } from "../kit/format.ts";
import { addressOf } from "../kit/place.ts";
import { taskAddress } from "../shell/address.ts";
import { type Folds, groupKey, planKey, useFolds } from "./folds.ts";
import {
  isDone,
  type MarkId,
  markOf,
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
  FailMark,
  Mark,
  Of,
  Progress,
  VersionIcon,
  VersionTag,
} from "./plan-parts.tsx";
import {
  type GroupData,
  type PlanData,
  type PlansData,
  type TaskData,
  usePlans,
} from "./reads.ts";
import "./plans.css";

/** What every row of the list needs beside its own data. */
interface Around {
  readonly factory: string;
  readonly folds: Folds;
  /** The tasks of every plan by their key: one may wait for a task of another plan. */
  readonly byKey: ReadonlyMap<string, TaskData>;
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

/** What a task waits for: the first by its name, and how many more, which open under the row. */
function Waits(props: {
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

/** The words at the end of a row; those that only repeat its mark are not read twice. */
const ENDS: ReadonlyMap<MarkId, string> = new Map([
  ["running", "Running"],
  ["person", "Waiting on you"],
  ["dropped", "Dropped"],
]);

function Task(props: {
  readonly around: Around;
  readonly plan: PlanData;
  readonly task: TaskData;
}) {
  const { around, plan, task } = props;
  const { key, title, waitsFor = [], pulls = [] } = task;
  const mark = markOf(task);
  const words = ENDS.get(mark);
  const fold = `waits ${plan.file} ${key}`;
  const end: ReactNode =
    words !== undefined ? (
      <span aria-hidden="true">{words}</span>
    ) : waitsFor.length > 0 ? (
      <Waits around={around} keys={waitsFor} fold={fold} />
    ) : pulls.length > 0 ? (
      pulls.map((pull) => <Pull key={pull.number} of={pull} />)
    ) : undefined;
  return (
    <li>
      <div className="ofs-plans-task" data-mark={mark}>
        <Mark of={mark} />
        <span className="ofs-plans-task-name">
          {task.task === undefined ? (
            <span>{title}</span>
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
        {end !== undefined && <span className="ofs-plans-end">{end}</span>}
      </div>
      {waitsFor.length > 1 && around.folds.isOpen(fold) && (
        <ul className="ofs-plans-waits">
          {waitsFor.map((one) => {
            const other = around.byKey.get(one);
            return (
              <li key={one}>
                {other !== undefined && <Mark of={markOf(other)} />}
                <span>{other?.title ?? one}</span>
              </li>
            );
          })}
        </ul>
      )}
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
  readonly around: Around;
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
    tasks.filter((task) => marks.includes(markOf(task)));
  const row = (task: TaskData) => (
    <Task key={task.key} around={around} plan={plan} task={task} />
  );
  const ended = tasks.filter((task) => ENDED.has(markOf(task))).map(row);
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
              {having("waiting", "not-started").map(row)}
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
  readonly around: Around;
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

function Listing(props: {
  readonly factory: string;
  readonly data: PlansData;
}) {
  const { factory, data } = props;
  const { unread } = data;
  const plans = data.plans ?? [];
  const folds = useFolds(plans);
  const byKey = new Map(plans.flatMap(tasksOf).map((task) => [task.key, task]));
  return (
    <div className="ofs-plans">
      {plans.length > 0 && <Summary plans={plans} />}
      {unread.map(({ file, reason }) => (
        <div key={file} className="ofs-plans-card">
          <FailMark />
          <div>
            <b>
              <code>{file}</code> can’t be read
            </b>
            <p>{reason}</p>
          </div>
        </div>
      ))}
      {plans.length + unread.length === 0 && (
        <div className="ofs-plans-card">
          <b>No plan yet</b>
        </div>
      )}
      {plans.length > 0 && (
        <ol className="ofs-plans-list" aria-label="Plans">
          {plans.map((plan, at) => (
            <Plan
              key={plan.file}
              around={{ factory, folds, byKey }}
              plan={plan}
              place={at + 1}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

const BONES = ["a", "b", "c", "d", "e", "f"];

const Loading = () => (
  <div className="ofs-plans" role="status">
    <span className="kit-spoken">Loading the plans</span>
    <div className="ofs-plans-sum" aria-hidden="true">
      <span className="ofs-plans-bone" />
    </div>
    <div className="ofs-plans-list" aria-hidden="true">
      {BONES.map((bone) => (
        <div key={bone} className="ofs-plans-plan ofs-plans-head">
          <span className="ofs-plans-bone" data-look="mark" />
          <span className="ofs-plans-bone" />
        </div>
      ))}
    </div>
  </div>
);

export function PlanList({ factory }: { readonly factory: string }) {
  const { data, isError, dataUpdatedAt } = usePlans(factory);
  if (data === undefined)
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
