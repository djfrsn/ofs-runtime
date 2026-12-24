/**
 * A long list of things of one kind, each row a link: the mark of its state, its name, and beside
 * it what it waits for, where it stands, how it began, what it cost and how old it is. Only the rows
 * in view are in the document, so thousands of them scroll as a dozen do.
 */
import { useVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { agoText, timeText } from "./format.ts";
import { Icon } from "./icon.tsx";
import "./long-rows.css";
import { Badge, Chip, StatusPill } from "./pill.tsx";
import { addressOf, type Place } from "./place.ts";
import { PlainPill } from "./record.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { type State, StateMark } from "./state-mark.tsx";
import { tokenPx } from "./token.ts";

/** What the mark at the start of a row says of it. */
export type RowMark =
  | "waiting"
  | "held"
  | "running"
  | "queued"
  | "done"
  /** It ended well because a person finished it. */
  | "hand"
  | "failed"
  | "ended";

export interface LongRow {
  readonly id: string;
  readonly to: Place;
  /** Its name, alone. */
  readonly text: string;
  /** All it is known by, as the title of its name; without it, the name. */
  readonly title?: string | undefined;
  readonly mark: RowMark;
  /** The state in a word, for who does not see the mark. */
  readonly state: string;
  /** How often it was sent back, and what that counts. */
  readonly back?: { readonly count: number; readonly detail: string };
  /** How often people stepped in from outside; absent when nobody did. */
  readonly stepIns?: number | undefined;
  /** What it waits for or how it ended, where the mark alone does not say it. */
  readonly pill?:
    | {
        readonly state: State | "none" | "hand";
        readonly word: string;
        readonly detail: string;
        /** The commit it ended with, after the word; only for `hand`. */
        readonly code?: string | undefined;
      }
    | undefined;
  /** An identifier that says where in the work it stands. */
  readonly place?: string | undefined;
  /** How it came to be, in a word, and more of that as the word's title. */
  readonly start?:
    | { readonly text: string; readonly detail: string }
    | undefined;
  /** What something outside the runtime says of it, in a word or two: a plugin's chips. */
  readonly added?: ReactNode;
  /** What it cost, as it is to be read: a missing cost is no zero. */
  readonly cost: { readonly text: string; readonly detail: string };
  /** Since when; null where nobody recorded it. */
  readonly at: string | null;
}

const Play = () => (
  <svg className="ofs-long-play" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M4.67 3.67 12.33 8l-7.66 4.33z" />
  </svg>
);

const Bars = () => (
  <svg className="ofs-long-bars" viewBox="0 0 16 16" aria-hidden="true">
    <rect x="4.33" y="3.67" width="2.4" height="8.67" rx="0.8" />
    <rect x="9.27" y="3.67" width="2.4" height="8.67" rx="0.8" />
  </svg>
);

/** The mark has one place, whatever its form. Two of the forms are the kit's own for a row. */
export function RowStateMark({ mark }: { readonly mark: RowMark }) {
  if (mark === "waiting") return <StateMark state="warn" row />;
  if (mark === "failed") return <StateMark state="fail" row />;
  return (
    <span className="kit-mark-place ofs-long-mark" data-mark={mark}>
      {mark === "held" && <Bars />}
      {mark === "running" && <Play />}
      {mark === "queued" && <Icon name="clock" />}
      {mark === "done" && <Icon name="check" />}
      {mark === "hand" && <RecordIcon name="hand" />}
      {mark === "ended" && <Icon name="level" />}
    </span>
  );
}

function Since(props: { readonly at: string | null; readonly now: string }) {
  const { at, now } = props;
  if (at === null) return <span className="ofs-long-age">not recorded</span>;
  return (
    <time className="ofs-long-age" dateTime={at} title={timeText(at)}>
      {agoText(at, now)}
    </time>
  );
}

function Pill({ pill }: { readonly pill: NonNullable<LongRow["pill"]> }) {
  const { state, word, detail, code } = pill;
  if (state === "hand")
    return (
      <>
        <PlainPill
          good
          icon="hand"
          text={code === undefined ? word : `${word} ·`}
          code={code}
          detail={detail}
        />
        <span className="kit-spoken">: {detail}</span>
      </>
    );
  if (state !== "none")
    return <StatusPill bare state={state} word={word} detail={detail} />;
  return (
    <span className="kit-pill ofs-long-plain" title={detail}>
      <span className="kit-pill-word">{word}</span>
      <span className="kit-spoken">: {detail}</span>
    </span>
  );
}

const RowLink = (props: { readonly row: LongRow; readonly now: string }) => {
  const { to, text, title, mark, state, back, pill, place, start } = props.row;
  const { cost, at, added, stepIns } = props.row;
  return (
    <a className="ofs-long-link" href={addressOf(to)} data-mark={mark}>
      <RowStateMark mark={mark} />
      <span className="ofs-long-text" title={title ?? text}>
        {text}
        <span className="kit-spoken">, {state}</span>
      </span>{" "}
      <span className="ofs-long-facts">
        {back !== undefined && (
          <span className="ofs-long-back" title={back.detail}>
            <Icon name="back" />
            {`sent back ${back.count.toLocaleString("en-US")}×`}
          </span>
        )}{" "}
        {stepIns !== undefined && (
          <>
            <span className="ofs-long-back" title="People stepped in">
              <RecordIcon name="hand" />
              {stepIns.toLocaleString("en-US")}
              <span className="kit-spoken">× people stepped in</span>
            </span>{" "}
          </>
        )}
        {pill !== undefined && <Pill pill={pill} />}{" "}
        {place !== undefined && <Badge mono text={place} />}{" "}
        {start !== undefined && (
          <Chip text={start.text} detail={start.detail} />
        )}{" "}
        {added !== undefined && <>{added} </>}
        <span className="ofs-long-cost" title={cost.detail}>
          {cost.text}
        </span>{" "}
        <Since at={at} now={props.now} />
      </span>
    </a>
  );
};

/** The element that scrolls the list: the nearest around it that scrolls, else the document. */
function scrollerOf(from: HTMLElement | null): Element | null {
  for (let one = from?.parentElement; one; one = one.parentElement) {
    const { overflowY } = getComputedStyle(one);
    if (overflowY === "auto" || overflowY === "scroll") return one;
  }
  return document.scrollingElement ?? document.documentElement;
}

/** How far under the top of what scrolls the list begins. */
function offsetIn(scroller: Element, list: HTMLElement): number {
  const from = scroller.getBoundingClientRect().top - scroller.scrollTop;
  return Math.round(list.getBoundingClientRect().top - from);
}

/**
 * The rows in the order given. The list is as high as all of its rows and scrolls with the page it
 * is on; a row is measured when it is drawn, so one whose facts go under its name in a narrow place
 * has the room it takes.
 */
export function LongRows(props: {
  /** What the rows are; the list's accessible name. */
  readonly label: string;
  readonly rows: readonly LongRow[];
  /** The moment the rows are of: how long ago is counted from it. */
  readonly now: string;
}) {
  const { label, rows, now } = props;
  const list = useRef<HTMLUListElement>(null);
  const [scroller, setScroller] = useState<Element | null>(null);
  const [margin, setMargin] = useState(0);
  const [sizes] = useState(() => ({
    row: tokenPx("size-long-row"),
    gap: tokenPx("size-long-row-gap"),
  }));
  // What stands over the list may become higher or lower: whatever holds the list, up to what
  // scrolls, is then of another size, and says so.
  useLayoutEffect(() => {
    const found = scrollerOf(list.current);
    setScroller(found);
    const place = () => {
      if (found !== null && list.current !== null)
        setMargin(offsetIn(found, list.current));
    };
    place();
    const watch = new ResizeObserver(place);
    for (
      let one: Element | null = list.current;
      one !== null && one !== found;
      one = one.parentElement
    )
      watch.observe(one);
    return () => watch.disconnect();
  }, []);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller,
    getItemKey: (index) => rows[index]?.id ?? index,
    estimateSize: () => sizes.row,
    gap: sizes.gap,
    scrollMargin: margin,
    overscan: 8,
  });
  return (
    <ul
      ref={list}
      className="ofs-long"
      aria-label={label}
      style={{ height: virtual.getTotalSize() }}
    >
      {virtual.getVirtualItems().map(({ key, index, start }) => {
        const row = rows[index];
        return (
          row && (
            <li
              key={key}
              ref={virtual.measureElement}
              data-index={index}
              className="ofs-long-one"
              aria-setsize={rows.length}
              aria-posinset={index + 1}
              style={{ transform: `translateY(${start - margin}px)` }}
            >
              <RowLink row={row} now={now} />
            </li>
          )
        );
      })}
    </ul>
  );
}
