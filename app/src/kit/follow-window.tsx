/**
 * A window of its own on a list that grows at its end. It opens at the newest row and follows it.
 * Who scrolls away stays where they are, whatever arrives, until they are back there; a button
 * says how many rows came meanwhile, and leads there.
 */
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import "./follow-window.css";
import { RecordIcon } from "./record-icon.tsx";
import { toStart } from "./scroller.ts";

/** As near to the end as this is at it, in pixels: a browser rounds where it scrolls to. */
const NEAR = 8;

const endOf = (area: HTMLElement) => area.scrollHeight - area.clientHeight;

/** Where the newest is shown: the end, or the start of the last row where that is higher than the window. */
function newestOf(area: HTMLElement): number {
  let row = [...area.querySelectorAll("li")].at(-1);
  for (let over = row; over !== undefined; ) {
    row = over;
    over = over.parentElement?.closest("li") ?? undefined;
  }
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

export function FollowWindow<Shown>(props: {
  readonly label: string;
  /** The rows by their ids, oldest first: one that was not there before is new. */
  readonly rows: readonly string[];
  /** What the list shows now. Who scrolled up keeps what was shown when they left the end. */
  readonly shows: Shown;
  /** Another one each time the reader opened or closed something in it from outside. */
  readonly turned: unknown;
  /** The id of the element to begin at, in place of the end. */
  readonly at?: string | undefined;
  readonly children: (shown: Shown) => ReactNode;
}) {
  const { label, rows, shows, turned, at, children } = props;
  const area = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState<{
    readonly shown: Shown;
    readonly rows: ReadonlySet<string>;
  }>();
  /** Unset while the reader is anywhere else: then nothing is followed. */
  const held = useRef<Held | undefined>("newest");
  /** The reader opened something: what grows by that is not followed. */
  const byHand = useRef(false);
  const reading = useRef<Reading>(undefined);
  const seenTurn = useRef(turned);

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

  const turn = useEffectEvent(() => {
    opensByHand();
    keepReading();
    measure();
  });
  useLayoutEffect(() => {
    if (seenTurn.current === turned) return;
    seenTurn.current = turned;
    turn();
  }, [turned]);

  const pressed = useEffectEvent(() => {
    opensByHand();
    measure();
  });
  useLayoutEffect(() => {
    const row = at === undefined ? null : document.getElementById(at);
    if (row === null) return;
    toStart(row);
    pressed();
  }, [at]);

  /** The window or what is in it has another height: the end, or what is read, stays in place. */
  const resized = useEffectEvent(() => {
    const box = area.current;
    if (box === null) return;
    if (held.current !== undefined && !byHand.current) {
      box.scrollTop = held.current === "end" ? endOf(box) : newestOf(box);
      return;
    }
    byHand.current = false;
    keepReading();
    measure();
  });
  useEffect(() => {
    if (area.current === null || list.current === null) return;
    if (!("ResizeObserver" in window)) return;
    const sizes = new ResizeObserver(() => resized());
    sizes.observe(area.current);
    sizes.observe(list.current);
    return () => sizes.disconnect();
  }, []);

  const toNewest = () => {
    if (area.current !== null) goToNewest(area.current);
  };
  const fresh =
    left === undefined ? 0 : rows.filter((id) => !left.rows.has(id)).length;
  return (
    <div className="ofs-window-frame">
      <div
        ref={area}
        className="ofs-window"
        role="region"
        aria-label={label}
        // Focusable, so the keyboard can scroll it.
        tabIndex={0}
        onScroll={measure}
        // What a press in it opened is drawn right after it, and may have its own way of staying.
        onClick={() =>
          queueMicrotask(() => {
            opensByHand();
            measure();
          })
        }
      >
        <div ref={list} className="ofs-window-list">
          {children(left === undefined ? shows : left.shown)}
        </div>
      </div>
      {left !== undefined && <Newest fresh={fresh} onPress={toNewest} />}
    </div>
  );
}
