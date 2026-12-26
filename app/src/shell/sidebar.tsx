/**
 * The sidebar: the Dashboard, every factory with its pages, the tasks that changed last, and who is
 * here. Collapsed, it is a rail with an icon for the Dashboard and one for each factory.
 */
import { useRef } from "react";
import { PAUSED, YOURS } from "../data/doing.ts";
import type { FrameData, RecentTask } from "../data/reads.ts";
import { titledOf } from "../data/title.ts";
import { Icon } from "../kit/icon.tsx";
import { type LinkKeys, NavButton, NavLink, NavOff } from "../kit/nav.tsx";
import { STANDS_IN, TitleWords } from "../kit/title.tsx";
import { Tooltip } from "../kit/tooltip.tsx";
import { pageAddress, taskAddress } from "./address.ts";
import { ageOf } from "./age.ts";
import { FactoryTile } from "./factory-tile.tsx";
import { type FactoryGroup, problemOf, wordsOf, workWords } from "./groups.ts";
import {
  type ItemCount,
  type NavigationItem,
  NOT_BUILT,
  written,
} from "./navigation.ts";
import { TasksRowEnd, WorkCounts } from "./running-tasks.tsx";
import "./sidebar.css";
import { type Mark, TaskMark } from "./task-mark.tsx";

export interface FactoryName {
  readonly id: string;
  readonly name: string;
}

function Count({ count }: { readonly count: ItemCount }) {
  return (
    <span className="shell-count">
      {written(count.value)}
      <span className="kit-spoken"> {count.label}</span>
    </span>
  );
}

/** At the end of a plugin's view: where it is from. */
const Source = ({ from }: { readonly from: string }) => (
  <span className="shell-source" title={`From the plugin ${from}`}>
    <Icon name="plugin" size="micro" fine />
    <span className="kit-spoken"> from the plugin {from}</span>
  </span>
);

function endOf({ count, from }: NavigationItem) {
  if (count !== undefined) return <Count count={count} />;
  return from === undefined ? undefined : <Source from={from} />;
}

/** The shortcut that leads to an address, where one does. */
type KeysFor = (address: string) => LinkKeys | undefined;

interface PagesProps {
  readonly group: FactoryGroup;
  readonly keysFor: KeysFor;
  /** The reader is in this factory: one of its pages may be where the reader is. */
  readonly viewed: boolean;
  readonly current: string | undefined;
  /** The task on the screen. */
  readonly task: string | undefined;
}

/** The way to the Tasks page, and beside it the count that opens the list of what runs. */
function TasksRow(props: PagesProps & { readonly address: string }) {
  const { group, keysFor, viewed, current, task, address } = props;
  const link = useRef<HTMLAnchorElement>(null);
  const said = workWords(group.running.length, group.waiting);
  return (
    <NavLink
      ref={link}
      icon="tasks"
      label="Tasks"
      href={address}
      current={viewed && current === "tasks"}
      end={said !== "" && <span className="kit-spoken">, {said}</span>}
      keys={keysFor(address)}
      beside={<TasksRowEnd group={group} task={task} link={link} />}
    />
  );
}

function Pages(props: PagesProps) {
  const { group, keysFor, viewed, current } = props;
  return (
    <nav aria-label={group.name} id={`pages-${group.id}`}>
      <ul className="shell-pages">
        {group.items.map((item) => (
          <li key={item.id}>
            {item.address === undefined ? (
              <NavOff icon={item.icon} label={item.label} why={NOT_BUILT} />
            ) : item.id === "tasks" ? (
              <TasksRow {...props} address={item.address} />
            ) : (
              <NavLink
                icon={item.icon}
                label={item.label}
                href={item.address}
                current={viewed && item.id === current}
                end={endOf(item)}
                keys={keysFor(item.address)}
              />
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The branch a factory's files are read from. Its line is there before the server has said. */
function Branch({ branch }: Pick<FactoryGroup, "branch">) {
  const words =
    branch === null ? "Viewing its folder" : `Viewing ${branch ?? ""}`;
  return (
    <p
      className="shell-branch"
      title={branch === undefined ? undefined : words}
    >
      <Icon name="branch" size="small" fine />
      <span className="shell-branch-words">
        {branch === undefined ? "\u00a0" : words}
      </span>
    </p>
  );
}

function Group(
  props: PagesProps & { readonly open: boolean; readonly onTurn: () => void },
) {
  const { group, open, onTurn } = props;
  const problem = problemOf(group);
  return (
    <li className="shell-group">
      <button
        type="button"
        className="shell-head"
        aria-expanded={open}
        aria-controls={`pages-${group.id}`}
        title={group.name}
        onClick={onTurn}
      >
        <span className="shell-chevron">
          <Icon name="chevron" size="small" fine />
        </span>
        <FactoryTile id={group.id} health={group.health} />
        <span className="shell-head-name">{group.name}</span>
        {group.words !== undefined && (
          <span className={problem === undefined ? "kit-spoken" : "shell-note"}>
            {group.words}
          </span>
        )}
        {!open && <WorkCounts {...group} />}
      </button>
      {open && (
        <>
          <Branch branch={group.branch} />
          <Pages {...props} />
        </>
      )}
    </li>
  );
}

/**
 * The mark of a task's state, and its word for who does not see the mark. The design draws three;
 * a task that ended well and one that does nothing have its dot, in the green and the grey of a
 * factory's state.
 */
const STATES = new Map<string, readonly [Mark, string]>([
  ["queued", ["idle", "Queued"]],
  ["running", ["running", "Running"]],
  ["waiting_gate", ["waiting", YOURS.waiting]],
  ["waiting_retry", ["idle", "Waiting"]],
  ["completed", ["done", "Completed"]],
  ["failed", ["failed", "Failed"]],
  ["cancelled", ["idle", "Cancelled"]],
]);

const BY_HAND: readonly [Mark, string] = ["done", "Finished by hand"];

const WAITS = {
  person: ["waiting", YOURS.waiting],
  step: ["idle", "Waiting"],
} as const;

const NOT_RUN: readonly [Mark, string] = ["idle", PAUSED.word];

/** One a person landed is finished, as the list of tasks and its own page have it. */
function stateOf({ status, finishedByHand, paused, waits }: RecentTask) {
  if (finishedByHand !== undefined) return BY_HAND;
  if (paused === true) return NOT_RUN;
  if (waits !== undefined) return WAITS[waits];
  return STATES.get(status) ?? (["idle", status] as const);
}

function Recents({ frame }: { readonly frame: FrameData | undefined }) {
  return (
    <section aria-labelledby="recents">
      <h2 id="recents" className="shell-label" data-after="true">
        Recents
      </h2>
      {frame?.recent.length === 0 && (
        <p className="shell-none">No task has been started yet.</p>
      )}
      <ul className="shell-recents">
        {frame?.recent.map((task) => {
          const [mark, word] = stateOf(task);
          const { text, standIn } = titledOf(task);
          const detail = `${task.factory.name} · ${ageOf(task.changedAt, frame.now)}`;
          return (
            <li key={`${task.factory.id}/${task.id}`}>
              <Tooltip
                side="right"
                text={`${text}, ${word}${standIn === true ? `\n${STANDS_IN}` : ""}`}
              >
                <a
                  className="shell-recent"
                  href={taskAddress(task.factory.id, task.id)}
                >
                  <TaskMark kind={mark} />
                  <span className="shell-recent-words">
                    <span className="shell-recent-name">
                      <TitleWords of={{ text, standIn }} />
                    </span>
                    <span className="kit-spoken">, {word}, </span>
                    <span className="shell-recent-detail">{detail}</span>
                  </span>
                </a>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Who is at the page: the first letter of the name on a tile, and the name. */
function Actor({ frame }: { readonly frame: FrameData | undefined }) {
  const name = frame?.actor.name;
  return (
    <p className="shell-actor" title={name}>
      {name !== undefined && (
        <>
          <span className="shell-avatar" aria-hidden="true">
            {Array.from(name.trim())[0]?.toUpperCase()}
          </span>
          <span className="shell-actor-name">{name}</span>
        </>
      )}
    </p>
  );
}

interface SidebarProps {
  /** Undefined until the server has answered. */
  readonly groups: readonly FactoryGroup[] | undefined;
  readonly frame: FrameData | undefined;
  /** Where the Dashboard is; undefined while there is no factory it could be of. */
  readonly dashboard: string | undefined;
  /** The factory the reader is in, when the page is one of a factory. */
  readonly viewed: string | undefined;
  /** The id of the item the reader is at. */
  readonly current: string | undefined;
  /** The task the reader is at, on the page of one. */
  readonly task: string | undefined;
  /** The id of the group that is open; empty when none is. */
  readonly opened: string;
  readonly onGroup: (id: string) => void;
  readonly rail: boolean;
  readonly onRail: () => void;
  readonly keysFor: KeysFor;
}

function DashboardRow(
  props: Pick<SidebarProps, "dashboard" | "current" | "rail" | "keysFor">,
) {
  const { dashboard, current, rail, keysFor } = props;
  const face = { icon: "dashboard", label: "Dashboard", rail } as const;
  return dashboard === undefined ? (
    <NavOff {...face} why="No factory is registered" />
  ) : (
    <NavLink
      {...face}
      href={dashboard}
      current={current === "dashboard"}
      keys={keysFor(dashboard)}
    />
  );
}

function Rail(props: SidebarProps) {
  const { groups = [], viewed, onRail, keysFor } = props;
  return (
    <div className="shell-side" data-rail="true">
      <NavButton
        icon="sidebar"
        label="Expand the sidebar"
        rail
        onClick={onRail}
      />
      <nav aria-label="Factories" className="shell-scroll">
        <ul className="shell-rail">
          <li>
            <DashboardRow {...props} />
          </li>
          {groups.map((group) => (
            <li key={group.id}>
              <NavLink
                icon={<FactoryTile id={group.id} health={group.health} />}
                label={group.name}
                tip={wordsOf(group)}
                href={pageAddress(group.id, "tasks")}
                current={group.id === viewed}
                waiting={
                  group.waiting > 0
                    ? {
                        count: written(group.waiting),
                        words: workWords(0, group.waiting),
                      }
                    : undefined
                }
                keys={keysFor(pageAddress(group.id, "tasks"))}
                rail
              />
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function Whole(props: SidebarProps) {
  const { groups, frame, viewed, current, task, opened } = props;
  const { onGroup, onRail, keysFor } = props;
  return (
    <div className="shell-side">
      <div className="shell-side-top">
        <DashboardRow {...props} />
        <Tooltip text={NOT_BUILT}>
          <button
            type="button"
            className="shell-side-button"
            aria-label="Search"
            aria-disabled="true"
          >
            <Icon name="search" fine />
          </button>
        </Tooltip>
        <button
          type="button"
          className="shell-side-button"
          aria-label="Collapse the sidebar"
          title="Collapse the sidebar"
          onClick={onRail}
        >
          <Icon name="sidebar" fine />
        </button>
      </div>
      <div className="shell-scroll">
        <section aria-labelledby="factories">
          <h2 id="factories" className="shell-label">
            Factories
          </h2>
          {groups?.length === 0 && (
            <p className="shell-none">No factory is registered.</p>
          )}
          <ul className="shell-groups">
            {groups?.map((group) => (
              <Group
                key={group.id}
                group={group}
                keysFor={keysFor}
                viewed={group.id === viewed}
                current={current}
                task={task}
                open={group.id === opened}
                onTurn={() => onGroup(group.id)}
              />
            ))}
          </ul>
        </section>
        <Recents frame={frame} />
      </div>
      <Actor frame={frame} />
    </div>
  );
}

export function Sidebar(props: SidebarProps) {
  const { rail } = props;
  return (
    <aside aria-label="Sidebar" className="shell-sidebar" data-rail={rail}>
      {rail ? <Rail {...props} /> : <Whole {...props} />}
    </aside>
  );
}
