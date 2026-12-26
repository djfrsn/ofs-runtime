/**
 * The queue as it stands, and what changes it: a column for each lane with what runs now, what is
 * next and what is later, and under them the Backlog. Each change is one command of `ofs queue`, and
 * what comes along with a move is the runtime's answer.
 */
import { Fragment, type ReactNode, type RefObject } from "react";
import { isStep, type QueueTarget } from "../../../src/app/act-queue.ts";
import { ActionMenu } from "../kit/action-menu.tsx";
import { numberText } from "../kit/format.ts";
import { BoardHead } from "./board-head.tsx";
import { LaneHeads, type Lanes, useLanes } from "./board-lanes.tsx";
import {
  BACKLOG_ID,
  type BoardData,
  type Column,
  foldOf,
  foldsOverTask,
  needsAny,
  nowFold,
  stoppedBy,
  targetOf,
} from "./board-model.ts";
import { Next, Now } from "./board-rows.tsx";
import { DeleteLane } from "./delete-lane.tsx";
import { alongText, type Block, type TasksByKey } from "./draft-model.ts";
import {
  Feature,
  type InDraft,
  type Movable,
  type OnBoard,
} from "./draft-rows.tsx";
import type { Folds } from "./folds.ts";
import { laneActions } from "./lane-head.tsx";
import type { Place } from "./places.ts";
import type { QueueActs } from "./queue-acts.ts";
import { type QueueData, useAlong } from "./queue-reads.ts";
import type { TaskData } from "./reads.ts";
import { SlotsRow } from "./slots-row.tsx";
import { rowsOnBoard, useMenu, useRowMenus } from "./use-board-rows.tsx";
import { useConnections } from "./use-connections.ts";
import { type LiftPlace, useLift } from "./use-lift.ts";
import { Ghost, type OpenMenu, useMoves } from "./use-moves.tsx";
import { type Slots, useSlots } from "./use-slots.ts";
import "./drafts.css";
import "./board-queue.css";

interface InBoard {
  readonly factory: string;
  readonly queue: QueueData;
  readonly board: BoardData;
  /** What the plans say of each task: whether it runs or waits for the person. */
  readonly told: ReadonlyMap<string, TaskData>;
  readonly acts: QueueActs;
  readonly folds: Folds;
  readonly root: RefObject<HTMLElement | null>;
  /** Where the reader was brought last, and what a commit has just brought. */
  readonly marked: Place | undefined;
  readonly fresh: ReadonlySet<string>;
  /** Opens a task in its window. */
  readonly onTask: InDraft["onTask"];
  /** Brings the reader to the row of a task. */
  readonly onShow: (key: string) => void;
  readonly runnerStopped: boolean;
}

const Blocks = (props: {
  readonly place: string;
  readonly blocks: readonly Block[];
  readonly draft: InDraft;
}) =>
  props.blocks.map((block) => (
    <Feature
      key={block.id}
      block={{ ...block, id: foldOf(props.place, block.id) }}
      draft={props.draft}
    />
  ));

/** So many lanes have the room of a draft; of more the handles and the lines give theirs to the names. */
const MOST_WIDE = 3;

const BANDS = ["Now", "Next", "Later"] as const;

/** One band of one lane. On a phone, where the lanes stand under each other, it has its name. */
const Cell = (props: {
  readonly column: Column;
  readonly band: (typeof BANDS)[number];
  readonly children: ReactNode;
}) => {
  const { column, band, children } = props;
  return (
    <div
      className="ofs-queue-cell"
      data-band={band.toLowerCase()}
      data-place={column.id}
    >
      {column.lane !== undefined && (
        <span className="ofs-queue-of">{column.lane}</span>
      )}
      {children}
    </div>
  );
};

/** The rest of the column whose lane is being named. */
const NewCell = (props: { readonly band: (typeof BANDS)[number] }) => (
  <div
    className="ofs-queue-cell"
    data-band={props.band.toLowerCase()}
    data-new
  />
);

const listsOf = ({ columns, aside }: BoardData) =>
  new Map<string, LiftPlace>([
    ...columns.map((column): [string, LiftPlace] => [
      column.id,
      {
        order: column.order,
        end: targetOf(column, false),
        front: targetOf(column, true),
      },
    ]),
    [BACKLOG_ID, { order: aside, end: "backlog" }],
  ]);

/** The name of the list a move goes to: another one, or the one it is in. */
function listName(
  { columns, aside }: BoardData,
  { keys: [key = ""] }: Movable,
  to: QueueTarget,
): string {
  const holding = (one: string) =>
    aside.includes(one)
      ? "Backlog"
      : (columns.find(({ order }) => order.includes(one))?.title ?? "Queue");
  if (to === "backlog") return "Backlog";
  if (isStep(to)) return holding(key);
  if ("before" in to) return holding(to.before);
  return to.lane ?? columns[0]?.title ?? "Queue";
}

interface InBands {
  readonly factory: string;
  readonly paused: boolean;
  readonly lanes: Lanes;
  readonly folds: Folds;
  readonly draft: InDraft & { readonly board: OnBoard };
}

/** What a lane has in a band. */
function InBand(
  props: InBands & {
    readonly column: Column;
    readonly band: (typeof BANDS)[number];
  },
) {
  const { factory, paused, lanes, folds, draft, column, band } = props;
  if (band === "Later")
    return <Blocks place={column.id} blocks={column.later} draft={draft} />;
  if (band === "Now")
    return (
      <Now
        factory={factory}
        column={column}
        board={draft.board}
        open={folds.isOpen(nowFold(column.id))}
        onTurn={() => folds.turn(nowFold(column.id))}
      />
    );
  return (
    <Next
      column={column}
      held={paused || column.paused}
      draft={draft}
      board={draft.board}
      onResume={(lane) => {
        lanes.lane.onPause(lane, false);
        lanes.left(lane);
      }}
    />
  );
}

/** The bands of every lane, and the heads over them. */
function Bands(
  props: InBands & {
    readonly columns: readonly Column[];
    readonly slots: Slots | undefined;
    readonly onMenu: (menu: OpenMenu) => void;
  },
) {
  const { columns, slots, onMenu, ...inBands } = props;
  const { lanes, draft } = inBands;
  const names = columns.flatMap(({ lane }) => lane ?? []);
  // Without lanes the one that gets a name is the queue itself.
  const isWider = lanes.adding && names.length > 0;
  const isTight = columns.length + (isWider ? 1 : 0) > MOST_WIDE;
  return (
    <div className="ofs-queue-lanes" data-sideways>
      <div className="ofs-queue-grid" data-tight={isTight || undefined}>
        <LaneHeads
          columns={columns}
          lanes={lanes}
          slots={slots}
          may={draft.may}
          onMenu={(at, { lane = "", paused: held }) =>
            onMenu({
              at,
              label: lane,
              actions: laneActions(
                at,
                { lane, paused: held },
                names,
                lanes.lane,
              ),
            })
          }
        />
        {BANDS.map((band) => (
          <Fragment key={band}>
            <h3 className="ofs-queue-band" data-band={band.toLowerCase()}>
              {band}
            </h3>
            {columns.map((column) => (
              <Cell key={column.id} column={column} band={band}>
                <InBand {...inBands} band={band} column={column} />
              </Cell>
            ))}
            {isWider && <NewCell band={band} />}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

const Backlog = (props: {
  readonly blocks: readonly Block[];
  readonly count: number;
  readonly draft: InDraft;
}) => (
  <section
    className="ofs-queue-backlog"
    aria-label="Backlog"
    data-place={BACKLOG_ID}
  >
    <h3>
      Backlog
      {props.count > 0 && <span>{numberText(props.count)}</span>}
    </h3>
    <div>
      {props.count === 0 ? (
        <p className="ofs-queue-none">Empty</p>
      ) : (
        <Blocks place={BACKLOG_ID} blocks={props.blocks} draft={props.draft} />
      )}
    </div>
  </section>
);

/** What would come along with what is dragged, and why. */
const comesWith = (
  byKey: TasksByKey,
  { keys }: Movable,
  along: readonly string[],
) =>
  along.length === 0
    ? undefined
    : {
        count: along.length,
        text: `${needsAny(byKey, keys, along) ? "Needs" : "Needed by"} ${alongText(byKey, along)}`,
      };

/** What is dragged, where it would go, and what the runtime says would come along. */
function useDrag(given: {
  readonly factory: string;
  readonly board: BoardData;
  readonly root: InBoard["root"];
  readonly may: boolean;
  readonly onDrop: (moved: Movable, to: QueueTarget) => void;
}) {
  const { factory, board, ...rest } = given;
  const { lifted, to, stays, ghost, onPointerDown } = useLift({
    ...rest,
    places: listsOf(board),
  });
  const aim = lifted && to && { keys: lifted.keys, to };
  const along = useAlong(factory, aim);
  const card = lifted !== undefined && (
    <Ghost
      at={ghost}
      lifted={lifted}
      stays={stays}
      along={comesWith(board.byKey, lifted, along)}
    />
  );
  return { lifted, along, card, onPointerDown };
}

export function Board(props: InBoard) {
  const { factory, queue, board, told, acts, folds, root } = props;
  const { marked, fresh, onTask, onShow, runnerStopped } = props;
  const { byKey, columns } = board;
  const may = acts.may === true;
  const paused = queue.paused === true;
  const moves = useMoves({
    acts,
    byKey,
    root,
    placeOf: (moved, to) => listName(board, moved, to),
    reveal: (key) => folds.open(foldsOverTask(board, key)),
  });
  const lanes = useLanes({ acts, go: moves.go, columns });
  const slots = useSlots(factory, queue, acts);
  const { lit, pinned, pin, follows } = useConnections(board);
  const menu = useMenu();
  const menus = useRowMenus({
    factory,
    byKey,
    menu,
    moves,
    pause: lanes.pause,
  });
  const { lifted, along, card, onPointerDown } = useDrag({
    factory,
    board,
    root,
    may,
    onDrop: (moved, to) => void moves.move(moved, to),
  });
  const isBusy = lifted !== undefined || menu.opened;
  const comes = new Set(lifted === undefined ? menu.reached : along);
  const draft = rowsOnBoard({
    board,
    told,
    may,
    folds,
    menus,
    moves,
    lifted,
    marked,
    fresh,
    // The name of a task under another one leads to its row, its own opens it.
    onTask: (key, from) => {
      if (from.matches("[data-opens]")) return onTask(key, from);
      onShow(key);
      pin(key);
    },
    lit: (key) =>
      isBusy ? (comes.has(key) ? "needed" : undefined) : lit?.get(key),
  });
  const { deleting } = lanes;
  return (
    <section className="ofs-queue" aria-label="Queue">
      <BoardHead
        factory={factory}
        stoppedBy={stoppedBy(queue)}
        paused={paused}
        runnerStopped={runnerStopped}
        may={acts.may}
        onPause={(next) => void lanes.pause(next, "the queue")}
        onNew={lanes.add}
      />
      <span role="status" className="kit-spoken">
        {lanes.said}
      </span>
      <div
        className="ofs-queue-board"
        data-dragging={lifted !== undefined || undefined}
        data-may={may || undefined}
        data-pinned={(pinned !== undefined && lit !== undefined) || undefined}
        onPointerDown={onPointerDown}
        {...follows}
      >
        <SlotsRow slots={slots} />
        <Bands
          factory={factory}
          paused={paused}
          columns={columns}
          slots={slots}
          lanes={lanes}
          folds={folds}
          draft={draft}
          onMenu={menu.open}
        />
        <Backlog
          blocks={board.backlog}
          count={board.aside.length}
          draft={draft}
        />
        {card}
      </div>
      <ActionMenu
        open={menu.opened}
        at={menu.menu?.at ?? null}
        label={menu.menu?.label ?? ""}
        actions={menu.menu?.actions ?? []}
        onClose={menu.close}
      />
      <DeleteLane
        factory={factory}
        column={deleting?.column}
        open={deleting?.open === true}
        onDelete={lanes.erase}
        onClose={lanes.closed}
      />
    </section>
  );
}
