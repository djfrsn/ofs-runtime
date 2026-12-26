/** The lanes of the queue as they are changed: named, renamed, moved, deleted and paused. */
import { useState } from "react";
import type { Column } from "./board-model.ts";
import {
  type LaneActs,
  laneGrip,
  LaneHead,
  LaneName,
  NEW_LANE,
} from "./lane-head.tsx";
import { countText, type QueueActs } from "./queue-acts.ts";
import type { useMoves } from "./use-moves.tsx";
import type { Slots } from "./use-slots.ts";

/** What of the lanes a reader does at this moment: names a new one, renames one, asks to delete one. */
interface LaneWork {
  readonly adding: boolean;
  readonly renaming: string | undefined;
  readonly deleting:
    | { readonly column: Column; readonly open: boolean }
    | undefined;
}
const NO_WORK: LaneWork = {
  adding: false,
  renaming: undefined,
  deleting: undefined,
};

/** The acts on lanes and pauses, each said and with the focus where the reader goes on. */
export function useLanes(given: {
  readonly acts: QueueActs;
  readonly go: ReturnType<typeof useMoves>["go"];
  readonly columns: readonly Column[];
}) {
  const { acts, go, columns } = given;
  const [work, set] = useState(NO_WORK);
  const [said, say] = useState("");
  const pause = async (
    paused: boolean,
    name: string,
    what?: { readonly lane: string } | { readonly task: string },
  ) => {
    const done = await acts.act({ act: paused ? "pause" : "resume", what });
    if (done !== undefined) say(`${paused ? "Paused" : "Resumed"} ${name}`);
  };
  const erase = async ({ lane = "" }: Column) => {
    const done = await acts.act({ act: "delete-lane", lane });
    go({ grips: [NEW_LANE] });
    if (done === undefined) return false;
    acts.say(done, {
      title: `Deleted ${lane}`,
      word:
        done.moved.length === 0
          ? "Queue"
          : `${countText(done.moved.length, "task")} moved to the Backlog`,
    });
    return true;
  };
  const order = async (lanes: readonly string[], moved: string) => {
    const done = await acts.act({ act: "order-lanes", lanes: [...lanes] });
    if (done !== undefined) say(`Moved ${moved}`);
    go({ grips: [laneGrip(moved)] });
  };
  const lane: LaneActs = {
    onPause: (name, paused) => void pause(paused, name, { lane: name }),
    onRename: (renaming) => set({ ...NO_WORK, renaming }),
    onOrder: (lanes, moved) => void order(lanes, moved),
    onDelete: (name) => {
      const column = columns.find((one) => one.lane === name);
      if (column === undefined) return;
      // Nothing is in it, so there is nothing to ask.
      if (column.order.length + column.now.length === 0) void erase(column);
      else set({ ...NO_WORK, deleting: { column, open: true } });
    },
  };
  return {
    ...work,
    said,
    pause,
    erase,
    lane,
    add: () => set({ ...NO_WORK, adding: true }),
    ended: () => set(NO_WORK),
    closed: () =>
      set(({ deleting }) => ({
        ...NO_WORK,
        deleting: deleting && { ...deleting, open: false },
      })),
    /** Names a new lane or renames one; false when it was refused. */
    save: async (name: string, old?: string) => {
      const done = await acts.act(
        old === undefined
          ? { act: "add-lane", name }
          : { act: "rename-lane", lane: old, name },
      );
      return done !== undefined;
    },
    /** From the field to the lane it named, or to where a new one is asked for. */
    left: (name?: string) =>
      go({ grips: [name === undefined ? NEW_LANE : laneGrip(name)] }),
  };
}

export type Lanes = ReturnType<typeof useLanes>;

const NewName = ({ lanes }: { readonly lanes: Lanes }) => (
  <LaneName
    name=""
    onSave={lanes.save}
    onDone={(here, saved) => {
      lanes.ended();
      if (here) lanes.left(saved);
    }}
  />
);

/** The head of each lane. Without a lane there is none, until one gets a name. */
export function LaneHeads(props: {
  readonly columns: readonly Column[];
  readonly lanes: Lanes;
  readonly slots: Slots | undefined;
  readonly may: boolean;
  readonly onMenu: (at: HTMLElement, column: Column) => void;
}) {
  const { columns, lanes, slots, may, onMenu } = props;
  const named = columns.filter(({ lane }) => lane !== undefined);
  if (named.length === 0 && !lanes.adding) return null;
  return (
    <>
      <span className="ofs-queue-corner" />
      {named.map((column) => {
        const { id, lane = "" } = column;
        return lanes.renaming === lane ? (
          <LaneName
            key={id}
            name={lane}
            onSave={(name) => lanes.save(name, lane)}
            onDone={(here, saved = lane) => {
              lanes.ended();
              if (here) lanes.left(saved);
            }}
          />
        ) : (
          <LaneHead
            key={id}
            lane={lane}
            slots={slots}
            may={may}
            onMenu={(at) => onMenu(at, column)}
          />
        );
      })}
      {lanes.adding && <NewName lanes={lanes} />}
    </>
  );
}
