/** What the rows of the queue say and do: their menus, their marks, and what stands at their end. */
import { useState } from "react";
import { isStep } from "../../../src/app/act-queue.ts";
import type { MenuAction } from "../kit/action-menu.tsx";
import { numberText } from "../kit/format.ts";
import { Icon, type IconName } from "../kit/icon.tsx";
import { useServices } from "../shell/services.ts";
import { type BoardData, saysOf, standOf } from "./board-model.ts";
import type { TasksByKey } from "./draft-model.ts";
import {
  type InDraft,
  type Lit,
  type Movable,
  type OnBoard,
  ToTop,
} from "./draft-rows.tsx";
import type { Folds } from "./folds.ts";
import { type Place, rowOf } from "./places.ts";
import { type QueuedTask, readSteps, type StepData } from "./queue-reads.ts";
import type { TaskData } from "./reads.ts";
import { moveActions, type OpenMenu, type useMoves } from "./use-moves.tsx";

type Told = ReadonlyMap<string, TaskData>;

/** How it stands, where its mark is not enough. */
function Stands(props: { readonly task: QueuedTask; readonly told: Told }) {
  const { task, told } = props;
  const mark = standOf(task, told);
  if (mark === "paused") return <span>Paused</span>;
  if (mark === "person")
    return (
      <span className="ofs-drafts-warn" aria-hidden="true">
        Needs you
      </span>
    );
  if (mark === "away") return <span>{saysOf(task, mark)}</span>;
  return task.needsDetails ? (
    <span className="ofs-drafts-warn">Needs details</span>
  ) : null;
}

/** So many reasons stand in a row; its window has all. */
const REASONS = 2;

/** The words under a task's name. */
function Words(props: { readonly task: QueuedTask; readonly told: Told }) {
  const { checkAgain = [] } = props.task;
  const more = checkAgain.length - REASONS;
  return (
    <>
      <Stands {...props} />
      {checkAgain.length > 0 && (
        <>
          <span className="ofs-queue-check">Check again</span>
          {checkAgain.slice(0, REASONS).map((reason) => (
            <span key={reason} className="ofs-queue-reason">
              {reason}
            </span>
          ))}
          {more > 0 && <span>{numberText(more)} more</span>}
        </>
      )}
    </>
  );
}
const hasWords = (task: QueuedTask, told: Told) =>
  task.needsDetails ||
  (task.checkAgain ?? []).length > 0 ||
  ["paused", "person", "away"].includes(standOf(task, told));

const Act = (props: {
  readonly label: string;
  readonly title: string;
  readonly icon: IconName;
  readonly opens?: "menu";
  readonly onPress: (at: HTMLElement) => void;
}) => (
  <button
    type="button"
    className="ofs-queue-act"
    data-still
    aria-label={props.label}
    aria-haspopup={props.opens}
    title={props.title}
    onClick={({ currentTarget }) => props.onPress(currentTarget)}
  >
    <Icon name={props.icon} />
  </button>
);

/** The menu that is open, and what would come along with the row of it the reader is at. */
export function useMenu() {
  // What it said stays drawn while it fades.
  const [menu, hold] = useState<OpenMenu>();
  const [opened, show] = useState(false);
  const [reached, reach] = useState<readonly string[]>([]);
  return {
    menu,
    opened,
    reached,
    reach,
    open: (next: OpenMenu) => {
      if (next.actions.length === 0) return;
      hold(next);
      show(true);
    },
    close: () => {
      show(false);
      reach([]);
    },
  };
}

/** Out of the Backlog there is a lane to choose, or the one queue. */
const isOut = ({ to }: StepData) => !isStep(to) && "front" in to;

/** The menus of a task and a feature. */
export function useRowMenus(given: {
  readonly factory: string;
  readonly byKey: TasksByKey;
  readonly menu: ReturnType<typeof useMenu>;
  readonly moves: ReturnType<typeof useMoves>;
  readonly pause: (
    paused: boolean,
    name: string,
    what: { readonly task: string },
  ) => Promise<void>;
}) {
  const { factory, byKey, menu, moves, pause } = given;
  const { ask } = useServices();
  const turn = async (of: Movable, task: QueuedTask) => {
    await pause(!task.paused, task.title, { task: task.key });
    moves.follow(of);
  };
  const pauseRow = (of: Movable): MenuAction[] => {
    const [key = ""] = of.keys;
    const task = of.grip === `task ${key}` ? byKey.get(key) : undefined;
    if (task === undefined) return [];
    return [
      {
        label: task.paused ? "Resume" : "Pause",
        icon: task.paused ? "play" : "pause",
        apart: true,
        takesFocus: true,
        onAct: () => void turn(of, task),
        onReach: () => menu.reach([]),
      },
    ];
  };
  const open = async (at: HTMLElement, of: Movable, out: boolean) => {
    const can = await readSteps(ask, factory, of.keys).catch(() => []);
    const steps = moveActions(
      out ? can.filter(isOut) : can,
      (to) => void moves.move(of, to),
      menu.reach,
    );
    menu.open({
      at,
      label: `Move ${of.name}`,
      actions: out ? steps : [...steps, ...pauseRow(of)],
    });
  };
  return { turn, open };
}

/** What every row of the board needs beside its own data. */
export function rowsOnBoard(given: {
  readonly board: BoardData;
  readonly told: Told;
  readonly may: boolean;
  readonly folds: Folds;
  readonly menus: ReturnType<typeof useRowMenus>;
  readonly moves: ReturnType<typeof useMoves>;
  readonly onTask: InDraft["onTask"];
  readonly lifted: Movable | undefined;
  readonly lit: (key: string) => Lit | undefined;
  /** Where the reader was brought last, and what a commit has just brought. */
  readonly marked: Place | undefined;
  readonly fresh: ReadonlySet<string>;
}): InDraft & { readonly board: OnBoard } {
  const { board, told, may, folds, menus, moves, onTask, lifted } = given;
  const { lit, marked, fresh } = given;
  const { byKey, columns, aside } = board;
  const draft: InDraft = {
    byKey,
    may,
    first: new Set(columns.flatMap(({ order }) => order.slice(0, 1))),
    lifted: new Set(lifted?.keys),
    isOpen: folds.isOpen,
    turn: folds.turn,
    onTask,
    onStep: (moved, step) => void moves.move(moved, step),
    onMenu: (at, of) => void menus.open(at, of, false),
  };
  const endOf = (of: Movable, task: QueuedTask | undefined) => {
    const [first] = of.keys;
    if (!may || first === undefined) return null;
    if (task?.paused === true)
      return (
        <Act
          label={`Resume ${of.name}`}
          title="Resume"
          icon="play"
          onPress={() => void menus.turn(of, task)}
        />
      );
    if (!aside.includes(first)) return <ToTop of={of} draft={draft} />;
    return (
      <Act
        label={`Move ${of.name} to a lane`}
        title="Move to a lane"
        icon="on"
        opens="menu"
        onPress={(at) => void menus.open(at, of, true)}
      />
    );
  };
  return {
    ...draft,
    board: {
      standing: (task) => {
        const mark = standOf(task, told);
        const says = mark === "running" ? "Running" : saysOf(task, mark);
        return { mark, says };
      },
      words: (task) =>
        hasWords(task, told) ? <Words task={task} told={told} /> : undefined,
      lit,
      row: (key) => rowOf({ at: "queue", key }, marked, fresh.has(key)),
      end: endOf,
    },
  };
}
