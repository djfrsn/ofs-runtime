/**
 * A window of its own on a list that grows at its end. It opens at the newest row and follows it.
 * Who scrolls away stays where they are, whatever arrives, until they are back there; a button
 * says how many rows came meanwhile, and leads there.
 */
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import "./follow-window.css";
import { RecordIcon } from "./record-icon.tsx";
import { goToRow, toStart, toTopOf } from "./scroller.ts";

/** As near to the end as this is at it, in pixels: a browser rounds where it scrolls to. */
const NEAR = 8;

const endOf = (area: HTMLElement) => area.scrollHeight - area.clientHeight;

/** The last row, or the last of those in it. */
function lastRowOf(area: HTMLElement): HTMLElement | undefined {
  let row = [...area.querySelectorAll("li")].at(-1);
  for (let over = row; over !== undefined; ) {
    row = over;
    over = over.parentElement?.closest("li") ?? undefined;
  }
  return row;
}

/** Where the newest is shown: the end, or the start of the last row where that is higher than the window. */
function newestOf(area: HTMLElement): number {
  const row = lastRowOf(area);
  const end = endOf(area);
  if (row === undefined) return end;
  const under =
    row.getBoundingClientRect().top - area.getBoundingClientRect().top;
  return Math.min(end, area.scrollTop + under);
}

/** Where the window is held while its reader is at the newest: where that is shown, or the end. */
type Held = "newest" | "end";

function heldAt(area: HTMLElement): Held | undefined {
  if (Math.abs(newestOf(area) - area.scrollTop) <= NEAR) return "newest";
  return endOf(area) - area.scrollTop <= NEAR ? "end" : undefined;
}

/** The row at the top of what is seen, and how far under the window's edge it begins. */
interface Reading {
  readonly row: Element;
  readonly top: number;
}

function readingIn(area: HTMLElement): Reading | undefined {
  const edge = area.getBoundingClientRect().top;
  for (const row of area.querySelectorAll("li")) {
    const { top, bottom } = row.getBoundingClientRect();
    if (bottom > edge) return { row, top: top - edge };
  }
  return undefined;
}

/** Something else of a page that scrolls in the same place: one view of it, from its beginning. */
export const ScrollWindow = (props: {
  readonly label: string;
  /** Beside the window of a page: as high as what is in it, up to a few rows. */
  readonly low?: boolean;
  readonly children: ReactNode;
}) => (
  <div
    className="ofs-window"
    data-low={props.low}
    role="region"
    aria-label={props.label}
    tabIndex={0}
  >
    {props.children}
  </div>
);

/** Scrolls to the newest, and gives the window the focus: the button that had it goes there. */
function goToNewest(area: HTMLElement) {
  area.focus({ preventScroll: true });
  const { matches } = matchMedia("(prefers-reduced-motion: reduce)");
  const newest = newestOf(area);
  area.scrollTo({
    // Who is further down in the newest row already goes on to its end.
    top: newest > area.scrollTop ? newest : endOf(area),
    behavior: matches ? "instant" : "smooth",
  });
}

/** The way to the newest, with how many rows came since the reader left it. */
const Newest = (props: {
  readonly fresh: number;
  readonly onPress: () => void;
}) => (
  <button type="button" className="ofs-window-newest" onClick={props.onPress}>
    <RecordIcon name="unfold" />
    {props.fresh > 0 && <span>{props.fresh.toLocaleString("en-US")} new</span>}
    <span className="kit-spoken">
      {props.fresh > 0 ? ": go to the newest" : "Go to the newest"}
    </span>
  </button>
);

type Box = RefObject<HTMLDivElement | null>;

/** Makes a change to what stands over the newest row, which stays where it is on the screen. */
export type PutOver = (change: () => void) => void;

/**
 * The room under a list: how far it can be scrolled where it is too short for that by itself, so that
 * its newest row stays where it was under what was put over it.
 */
function useRoom(area: Box, list: Box) {
  const room = useRef<number>(undefined);
  const make = (top: number | undefined) => {
    room.current = top;
    if (area.current === null || list.current === null) return;
    const { paddingTop, paddingBottom } = getComputedStyle(area.current);
    const padding =
      (Number.parseFloat(paddingTop) || 0) +
      (Number.parseFloat(paddingBottom) || 0);
    list.current.style.minHeight =
      top === undefined ? "" : `${top + area.current.clientHeight - padding}px`;
  };
  return {
    /** Makes the change, with the last row held where it is. */
    hold: (change: () => void) => {
      const box = area.current;
      const row = box === null ? undefined : lastRowOf(box);
      if (box === null || row === undefined) {
        change();
        return;
      }
      const was = row.getBoundingClientRect().top;
      flushSync(change);
      make(undefined);
      const top = box.scrollTop + row.getBoundingClientRect().top - was;
      if (top > endOf(box)) make(top);
      box.scrollTop = top;
    },
    /** The window may have another height. */
    keep: () => {
      if (room.current !== undefined) make(room.current);
    },
    /** What it was made for may be gone, unless the reader turned something in the list itself. */
    release: () => {
      if (area.current?.contains(document.activeElement) !== true)
        make(undefined);
    },
  };
}

/** What scrolls, with the list in it. */
const Area = (props: {
  readonly label: string;
  readonly area: Box;
  readonly list: Box;
  readonly onScroll: () => void;
  /** The reader is about to scroll it, or to press something in it. */
  readonly onMove: () => void;
  /** After a press in it. */
  readonly onPress: () => void;
  readonly children: ReactNode;
}) => (
  <div
    ref={props.area}
    className="ofs-window"
    role="region"
    aria-label={props.label}
    // Focusable, so the keyboard can scroll it.
    tabIndex={0}
    onScroll={props.onScroll}
    // A scroll alone does not say whose it is: the browser scrolls too when the list gets shorter.
    onWheel={props.onMove}
    onTouchMove={props.onMove}
    onPointerDown={props.onMove}
    onKeyDown={props.onMove}
    // What a press in it opened is drawn right after it, and may have its own way of staying.
    onClick={() => queueMicrotask(props.onPress)}
  >
    <div ref={props.list} className="ofs-window-list">
      {props.children}
    </div>
  </div>
);

/** Tells when the window or what is in it has another height. */
function useResized(area: Box, list: Box, onResize: () => void): void {
  const resized = useEffectEvent(onResize);
  useEffect(() => {
    if (area.current === null || list.current === null) return;
    if (!("ResizeObserver" in window)) return;
    const sizes = new ResizeObserver(() => resized());
    sizes.observe(area.current);
    sizes.observe(list.current);
    return () => sizes.disconnect();
  }, [area, list]);
}

interface FollowWindowProps<Shown> {
  readonly label: string;
  /** The rows by their ids, oldest first: one that was not there before is new. */
  readonly rows: readonly string[];
  /** What the list shows now. Who scrolled up keeps what was shown when they left the end. */
  readonly shows: Shown;
  /** Another one each time the reader opened or closed something in it from outside. */
  readonly turned: unknown;
  /** The id of the element to begin at, in place of the end. */
  readonly at?: string | undefined;
  /**
   * The id of the row the reader asked for, which is the id of its element too: it is brought to the
   * start of the window and has the focus. Each time it changes to one, that is gone to.
   */
  readonly goTo?: string | undefined;
  readonly children: (shown: Shown, putOver: PutOver) => ReactNode;
}

export function FollowWindow<Shown>(props: FollowWindowProps<Shown>) {
  const { label, rows, shows, turned, at, goTo, children } = props;
  const area = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const room = useRoom(area, list);
  const [left, setLeft] = useState<{
    readonly shown: Shown;
    readonly rows: ReadonlySet<string>;
  }>();
  const [asked, setAsked] = useState(goTo);
  if (asked !== goTo) {
    setAsked(goTo);
    // It may have come after the reader left the end: the list as it is now has it.
    if (goTo !== undefined) setLeft(undefined);
  }
  /** Unset while the reader is anywhere else: then nothing is followed. */
  const held = useRef<Held | undefined>("newest");
  /** The reader opened something: what grows by that is not followed. */
  const byHand = useRef(false);
  const reading = useRef<Reading>(undefined);
  const seenTurn = useRef(turned);
  /** The row that was gone to: it is held where it is until the reader moves on or a newer row is followed. */
  const sought = useRef<HTMLElement>(undefined);

  const measure = () => {
    if (area.current === null) return;
    held.current = heldAt(area.current);
    if (held.current === undefined) {
      reading.current = readingIn(area.current);
      setLeft((was) => was ?? { shown: shows, rows: new Set(rows) });
    } else {
      reading.current = undefined;
      setLeft(undefined);
    }
  };

  /** The reader is about to move in the list: from then on what they read is held, and not that row. */
  const letGo = () => {
    sought.current = undefined;
  };

  /** Until what was opened is drawn and measured, which is by the end of the next frame. */
  const opensByHand = () => {
    byHand.current = true;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        byHand.current = false;
      }),
    );
  };

  const newest = rows.at(-1);
  useLayoutEffect(() => {
    byHand.current = false;
    const box = area.current;
    if (held.current === undefined || box === null) return;
    held.current = "newest";
    sought.current = undefined;
    box.scrollTop = newestOf(box);
  }, [newest, rows.length]);

  /** What is read is put back where it was in the window. */
  const keepReading = () => {
    const was = reading.current;
    if (area.current === null || was?.row.isConnected !== true) return;
    const { top } = area.current.getBoundingClientRect();
    area.current.scrollTop +=
      was.row.getBoundingClientRect().top - top - was.top;
  };

  /** After the reader turned something in it. */
  const settle = () => {
    opensByHand();
    measure();
  };

  const putOver: PutOver = (change) => {
    letGo();
    room.hold(change);
    settle();
  };

  const turn = useEffectEvent(() => {
    room.release();
    keepReading();
    settle();
  });
  useLayoutEffect(() => {
    if (seenTurn.current === turned) return;
    seenTurn.current = turned;
    turn();
  }, [turned]);

  const pressed = useEffectEvent(() => settle());
  useLayoutEffect(() => {
    const row = at === undefined ? null : document.getElementById(at);
    if (row === null) return;
    toStart(row);
    pressed();
  }, [at]);
  useLayoutEffect(() => {
    const row = goTo === undefined ? null : document.getElementById(goTo);
    if (row === null || area.current === null) return;
    goToRow(row, area.current);
    sought.current = row;
    pressed();
  }, [goTo]);

  /** The window or what is in it has another height: the end, or what is read, stays in place. */
  useResized(area, list, () => {
    const box = area.current;
    if (box === null) return;
    room.keep();
    // What stands over it may be read only now, and is higher then.
    if (sought.current?.isConnected === true) {
      toTopOf(box, sought.current);
      measure();
      return;
    }
    if (held.current !== undefined && !byHand.current) {
      box.scrollTop = held.current === "end" ? endOf(box) : newestOf(box);
      return;
    }
    byHand.current = false;
    keepReading();
    measure();
  });

  const toNewest = () => {
    letGo();
    if (area.current !== null) goToNewest(area.current);
  };
  const fresh =
    left === undefined ? 0 : rows.filter((id) => !left.rows.has(id)).length;
  return (
    <div className="ofs-window-frame">
      <Area
        label={label}
        area={area}
        list={list}
        onScroll={measure}
        onMove={letGo}
        onPress={settle}
      >
        {children(left === undefined ? shows : left.shown, putOver)}
      </Area>
      {left !== undefined && <Newest fresh={fresh} onPress={toNewest} />}
    </div>
  );
}
