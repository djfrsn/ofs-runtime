/**
 * What the page holds about Elapsed time: the times as they grow, whether the section in the card is
 * open, and which kind the timeline shows in its place, with the rows a person opened there.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import type { TimeKind } from "../../kit/elapsed.tsx";
import { useClock } from "../../shell/clock.ts";
import { useServices } from "../../shell/services.ts";
import { forgeOf, spentOf, type TaskSpent } from "./elapsed.ts";
import { elapsedQuery } from "./elapsed-reads.ts";
import type { TaskData } from "./reads.ts";

function useElapsedRead(task: TaskData) {
  const { ask } = useServices();
  return useQuery(elapsedQuery(ask, task.factory.id, task.id));
}

/** The times of the task as they were when the server answered; none from a server without them. */
export function useSpentAtRead(task: TaskData): TaskSpent | undefined {
  const { data } = useElapsedRead(task);
  const forge = forgeOf(task.repositories);
  return useMemo(
    () => (data ? spentOf(data, Date.parse(data.now), forge) : undefined),
    [data, forge],
  );
}

/** The same, counted on each second while the task's time goes on. */
export function useSpent(task: TaskData): TaskSpent | undefined {
  const { data, dataUpdatedAt } = useElapsedRead(task);
  const forge = forgeOf(task.repositories);
  const clock = useClock(
    data?.now ?? "",
    dataUpdatedAt,
    data?.running === true,
  );
  return useMemo(
    () => (data ? spentOf(data, clock, forge) : undefined),
    [data, clock, forge],
  );
}

/** One kind in colour, or all of them. */
export type Picked = TimeKind | "all";

/** The id of the head of the waterfall, which takes the focus when it is shown or changes. */
export const STRIP_ID = "elapsed-shown";

export interface ElapsedView {
  readonly picked: Picked | undefined;
  readonly isOpen: boolean;
  readonly turn: () => void;
  readonly close: () => void;
  /** A press on an area; the visits are those that are open in the timeline now. */
  readonly choose: (kind: TimeKind, opened: ReadonlySet<number>) => void;
  /** All kinds, from one. */
  readonly all: () => void;
  /** The kind that was chosen has no time left: all kinds from now on, also when it has some again. */
  readonly forget: () => void;
  /** Back to the timeline as it was. */
  readonly leave: () => void;
  /** The visits whose attempts are shown in the waterfall. */
  readonly rows: ReadonlySet<number>;
  readonly turnRow: (n: number) => void;
}

const NONE: ReadonlySet<number> = new Set();

export function useElapsedView(timeline: {
  readonly shown: boolean;
  readonly show: () => void;
}): ElapsedView {
  const [picked, setPicked] = useState<Picked>();
  const [isOpen, setOpen] = useState(false);
  const [rows, setRows] = useState(NONE);
  /** Drawn at once, so that what is gone to is there. */
  const put = (next: Picked) => {
    timeline.show();
    flushSync(() => {
      setPicked(next);
      setOpen(false);
    });
    const strip = document.getElementById(STRIP_ID);
    strip?.focus({ preventScroll: true });
    strip?.scrollIntoView({ block: "nearest" });
  };
  return {
    picked,
    isOpen,
    turn: () => setOpen(!isOpen),
    close: () => setOpen(false),
    choose: (kind, opened) => {
      // From another view the same area goes back to what it showed.
      const again = timeline.shown && picked === kind;
      if (picked === undefined) setRows(opened);
      put(again ? "all" : kind);
    },
    all: () => put("all"),
    forget: () => setPicked("all"),
    leave: () => {
      if (picked !== undefined) flushSync(() => setPicked(undefined));
    },
    rows,
    turnRow: (n) =>
      setRows(
        rows.has(n)
          ? new Set([...rows].filter((one) => one !== n))
          : new Set([...rows, n]),
      ),
  };
}
