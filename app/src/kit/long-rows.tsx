/**
 * A long list of things of one kind, each row a link: the mark of its state, its name, and beside
 * it what it waits for, where it stands, how it began, what it cost and how old it is. Only the rows
 * in view are in the document, so thousands of them scroll as a dozen do.
 */
import { useVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { agoText } from "./format.ts";
import { GuaranteePill } from "./guarantees.tsx";
import { Icon } from "./icon.tsx";
import "./long-rows.css";
import { Badge, StatusPill } from "./pill.tsx";
import { addressOf, type Place } from "./place.ts";
import { PlainPill } from "./record.tsx";
import { PullNamed, type ShownPull } from "./pull-mark.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { type RowMark, RowStateMark } from "./row-mark.tsx";
import {
  RowTip,
  RowTipLink,
  type RowTipOf,
  type SaysOfRow,
  useRowTip,
} from "./row-tip.tsx";
import { type ShownStart, StartChip } from "./start-mark.tsx";
import type { State } from "./state-mark.tsx";
import { StateMarks } from "./states.tsx";
import { type Titled, TitleWords } from "./title.tsx";
import { tokenPx } from "./token.ts";

export interface LongRow extends Titled {
  readonly id: string;
  readonly to: Place;
  readonly mark: RowMark;
  /** The state in a word, for who does not see the mark. */
  readonly state: string;
  /** How often it was sent back; absent when it never was. */
  readonly back?: number | undefined;
  /** How often people stepped in from outside; absent when nobody did. */
  readonly stepIns?: number | undefined;
  /** What became of what its application promises: some broke, or all were kept. */
  readonly guarantees?:
    | { readonly end: "kept" | "broken"; readonly text: string }
    | undefined;
  /** What it waits for or how it ended, where the mark alone does not say it. */
  readonly pill?:
    | {
        readonly state: State | "none" | "hand";
        readonly word: string;
        readonly detail: string;
        /** When it goes on, after the word: `Tries again 14:30`; only for `none`. */
        readonly when?: string | undefined;
        /** The commit it ended with, after the word; only for `hand`. */
        readonly code?: string | undefined;
      }
    | undefined;
  /** Where in the work it stands, and the identifier of that where it has another name. */
  readonly place?:
    | { readonly text: string; readonly detail?: string | undefined }
    | undefined;
  /** Who or what started it. */
  readonly start?: ShownStart | undefined;
  /** What something outside the runtime says of it, in a word or two: a plugin's chips. */
  readonly added?: ReactNode;
  /** How far it is in the states of its factory. */
  readonly states?: Parameters<typeof StateMarks>[0] | undefined;
  /** Its pull request, which stands at the end of the row and leads to the forge. */
  readonly pull?: ShownPull | undefined;
  /** What it cost, as it is to be read: a missing cost is no zero. */
  readonly cost: string;
  /** Since when; null where nobody recorded it. */
  readonly at: string | null;
}

/** How long ago it began, at the end of what is said of it. */
export function RowSince(props: {
  readonly at: string | null;
  readonly now: string;
}) {
  const { at, now } = props;
  if (at === null) return <span className="ofs-long-age">not recorded</span>;
  return (
    <time className="ofs-long-age" dateTime={at}>
      {agoText(at, now)}
    </time>
  );
}

/** The state in words. A list and a board of the same things say it alike. */
export function RowPill(props: {
  readonly pill: NonNullable<LongRow["pill"]>;
}) {
  const { pill } = props;
  const { state, word, detail, when, code } = pill;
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
      {/* Apart from the word, which is cut before it where the room is short. */}
      {when !== undefined && (
        <>
          {" "}
          <span className="ofs-long-when">· {when}</span>
        </>
      )}
      <span className="kit-spoken">: {detail}</span>
    </span>
  );
}

export const SentBack = ({ times }: { readonly times: number }) => (
  <span className="ofs-long-back">
    <Icon name="back" />
    {`sent back ${times.toLocaleString("en-US")}×`}
  </span>
);

function RowLink(props: {
  readonly row: LongRow;
  readonly now: string;
  readonly tip: RowTipOf;
  readonly says: boolean;
}) {
  const { id, to, mark, state, back, pill, place, start } = props.row;
  const { cost, at, added, stepIns, guarantees, states } = props.row;
  return (
    <RowTipLink
      of={props.tip}
      id={id}
      says={props.says}
      mark={mark}
      className="ofs-long-link"
      href={addressOf(to)}
    >
      <RowStateMark mark={mark} />
      <span className="ofs-long-text">
        <TitleWords
          of={props.row}
          spoken={<span className="kit-spoken">, {state}</span>}
        />
      </span>{" "}
      <span className="ofs-long-facts">
        {back !== undefined && <SentBack times={back} />}{" "}
        {stepIns !== undefined && (
          <>
            <span className="ofs-long-back">
              <RecordIcon name="hand" />
              {stepIns.toLocaleString("en-US")}
              <span className="kit-spoken">× people stepped in</span>
            </span>{" "}
          </>
        )}
        {guarantees !== undefined && (
          <>
            <GuaranteePill {...guarantees} icon="target" />{" "}
          </>
        )}
        {pill !== undefined && <RowPill pill={pill} />}{" "}
        {place !== undefined && <Badge mono {...place} />}{" "}
        {start !== undefined && <StartChip start={start} />}{" "}
        {added !== undefined && (
          <span className="ofs-long-added">{added} </span>
        )}
        {states !== undefined && (
          <>
            <StateMarks {...states} />{" "}
          </>
        )}
        <span className="ofs-long-cost">{cost}</span>{" "}
        <RowSince at={at} now={props.now} />
      </span>
    </RowTipLink>
  );
}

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
  /** What a row says of itself while it is pointed at or has the focus; drawn only then. */
  readonly says?: SaysOfRow | undefined;
  /** The row that says more of itself without being pointed at, for the workbench. */
  readonly open?: string | undefined;
}) {
  const { label, rows, now, says } = props;
  const tip = useRowTip();
  const list = useRef<HTMLUListElement>(null);
  const [scroller, setScroller] = useState<Element | null>(null);
  const [margin, setMargin] = useState(0);
  const [sizes] = useState(() => ({
    // With the line under it.
    row: tokenPx("size-long-row") + tokenPx("border-width"),
    two: tokenPx("size-long-row-two") + tokenPx("border-width"),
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
    estimateSize: (index) =>
      rows[index]?.ticket === undefined ? sizes.row : sizes.two,
    scrollMargin: margin,
    overscan: 8,
  });
  return (
    <>
      <ul
        ref={list}
        className="ofs-long"
        // Where one has a pull request every row keeps room for it, so what a row ends with stays in line.
        data-pulls={rows.some(({ pull }) => pull !== undefined) || undefined}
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
                data-pull={row.pull !== undefined || undefined}
                aria-setsize={rows.length}
                aria-posinset={index + 1}
                style={{ transform: `translateY(${start - margin}px)` }}
              >
                <RowLink
                  row={row}
                  now={now}
                  tip={tip}
                  says={says !== undefined}
                />
                {/* Beside the link and not in it: a link holds no link. */}
                {row.pull !== undefined && (
                  <span className="ofs-long-pull">
                    <PullNamed pull={row.pull} />
                  </span>
                )}
              </li>
            )
          );
        })}
      </ul>
      {says !== undefined && <RowTip of={tip} says={says} open={props.open} />}
    </>
  );
}
