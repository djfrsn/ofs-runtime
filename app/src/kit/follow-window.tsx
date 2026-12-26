/**
 * A window of its own on a list that grows at its end. It opens at the newest row and follows it.
 * Who scrolls away stays where they are, whatever arrives, until they are back there; a button
 * says how many rows came meanwhile, and leads there. A row may hold such a window itself, as a
 * conversation does: while that is in sight it is what is read, and it stays where it is.
 */
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import "./follow-window.css";
import { RecordIcon } from "./record-icon.tsx";
import {
  type Box,
  endOf,
  lastRowOf,
  newestOf,
  rowsIn,
  useReader,
  WINDOW,
} from "./follow-reader.ts";
import { goToRow, toStart, toTopOf } from "./scroller.ts";

/**
 * Says at the tabs the window is in how high what is in it is, and how high the tabs are with all of
 * that in sight. Where a question stands under them they get no higher (`record.css`), so that it
 * follows what it is about. The view that leaves is not drawn, and says nothing.
 */
function sayHeight(area: HTMLElement, rows: HTMLElement) {
  const tabs = area.closest<HTMLElement>(".kit-tabs-root");
  // One in a row of another is a part of what that one says.
  if (area.parentElement?.closest(WINDOW) != null) return;
  if (tabs === null || area.offsetHeight === 0) return;
  const { paddingTop, paddingBottom } = getComputedStyle(area);
  const all = Math.ceil(
    rows.getBoundingClientRect().height +
      Number.parseFloat(paddingTop) +
      Number.parseFloat(paddingBottom),
  );
  const around = tabs.offsetHeight - area.offsetHeight;
  tabs.style.setProperty("--ofs-window-rows", `${all}px`);
  tabs.style.setProperty("--ofs-window-tabs", `${around + all}px`);
}

/** Something else of a page that scrolls in the same place: one view of it, from its beginning. */
export function ScrollWindow(props: {
  readonly label: string;
  /** Beside the window of a page: as high as what is in it, up to a few rows. */
  readonly low?: boolean;
  readonly children: ReactNode;
}) {
  const area = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  useResized(area, rows, () => {
    if (area.current !== null && rows.current !== null)
      sayHeight(area.current, rows.current);
  });
  return (
    <div
      ref={area}
      className="ofs-window"
      data-low={props.low}
      role="region"
      aria-label={props.label}
      tabIndex={0}
    >
      <div ref={rows} className="ofs-window-list">
        {props.children}
      </div>
    </div>
  );
}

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
  readonly beside: boolean;
  readonly onPress: () => void;
}) => (
  <button
    type="button"
    className="ofs-window-newest"
    data-beside={props.beside}
    onClick={props.onPress}
  >
    <RecordIcon name="unfold" />
    {props.fresh > 0 && <span>{props.fresh.toLocaleString("en-US")} new</span>}
    <span className="kit-spoken">
      {props.fresh > 0 ? ": go to the newest" : "Go to the newest"}
    </span>
  </button>
);

/** Makes a change to what stands over the newest row. */
export type PutOver = (change: () => void) => void;

/** How high the rows under a change of the list are together; `before` are the rows it had until then. */
function highUnder(area: HTMLElement, before: readonly Element[]): number {
  const after = rowsIn(area);
  const [fewer, more] =
    before.length < after.length ? [before, after] : [after, before];
  const same = new Set<Element>(fewer);
  const changed = more.findLastIndex((row) => !same.has(row));
  const first = after[after.length - (more.length - 1 - changed)];
  const last = after.at(-1);
  if (first === undefined || last === undefined) return 0;
  return (
    last.getBoundingClientRect().bottom - first.getBoundingClientRect().top
  );
}

/**
 * Rows under the change that are together at least as high as the window fill it, so they stay where
 * they are on the screen. Over fewer there is room to see what comes: the window goes to its
 * beginning, where the button that was pressed is, with what it brought under it.
 */
function changeOver(area: HTMLElement | null, change: () => void) {
  const row = area === null ? undefined : lastRowOf(area);
  if (area === null || row === undefined) {
    change();
    return;
  }
  const before = rowsIn(area);
  const was = row.getBoundingClientRect().top;
  flushSync(change);
  area.scrollTop =
    highUnder(area, before) >= area.clientHeight
      ? area.scrollTop + row.getBoundingClientRect().top - was
      : 0;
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
  const { left, setLeft, held, measure, scrolled, toHeld, keepReading } =
    useReader(area, rows, shows);
  const [asked, setAsked] = useState(goTo);
  if (asked !== goTo) {
    setAsked(goTo);
    // It may have come after the reader left the end: the list as it is now has it.
    if (goTo !== undefined) setLeft(undefined);
  }
  /** The reader opened something: what grows by that is not followed. */
  const byHand = useRef(false);
  const seenTurn = useRef(turned);
  /** The row that was gone to: it is held where it is until the reader moves on or a newer row is followed. */
  const sought = useRef<HTMLElement>(undefined);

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
  const arrived = useEffectEvent(() => {
    byHand.current = false;
    const box = area.current;
    if (held.current === undefined || box === null) return;
    held.current = "newest";
    sought.current = undefined;
    toHeld(box);
  });
  useLayoutEffect(() => arrived(), [newest, rows.length]);

  /** After the reader turned something in it. */
  const settle = () => {
    opensByHand();
    measure();
  };

  const putOver: PutOver = (change) => {
    letGo();
    changeOver(area.current, change);
    settle();
  };

  const turn = useEffectEvent(() => {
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
    if (list.current !== null) sayHeight(box, list.current);
    // What stands over it may be read only now, and is higher then.
    if (sought.current?.isConnected === true) {
      toTopOf(box, sought.current);
      measure();
      return;
    }
    if (held.current !== undefined && !byHand.current) {
      toHeld(box);
      return;
    }
    byHand.current = false;
    keepReading(true);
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
        onScroll={scrolled}
        onMove={letGo}
        onPress={settle}
      >
        {children(left === undefined ? shows : left.shown, putOver)}
      </Area>
      {left !== undefined && (left.away || fresh > 0) && (
        <Newest fresh={fresh} beside={left.beside} onPress={toNewest} />
      )}
    </div>
  );
}
