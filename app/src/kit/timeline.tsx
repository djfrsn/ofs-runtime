import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef, useState } from "react";
import { type DataState, InPlace, READY } from "./data-state.tsx";
import { timeText } from "./format.ts";
import { Link } from "./link.tsx";
import type { Place } from "./place.ts";
import { StateWord, type Tone } from "./state-word.tsx";
import { tokenPx } from "./token.ts";
import "./timeline.css";

export interface TimelineRow {
  readonly id: string;
  readonly at: string;
  readonly status: {
    readonly tone: Tone;
    readonly word: string;
    readonly live?: boolean;
  };
  readonly text: string;
  /** The plugin a row is from, when it is not the control room's own. */
  readonly from?: string;
  /** Makes the text a link. */
  readonly to?: Place;
}

function Entry(props: { readonly row: TimelineRow }) {
  const { at, status, text, from, to } = props.row;
  return (
    <>
      <time className="ofs-timeline-time" dateTime={at}>
        {timeText(at)}
      </time>
      <StateWord tone={status.tone} word={status.word} live={status.live} />
      <div className="ofs-timeline-text">
        {to === undefined ? text : <Link text={text} to={to} />}
        {from !== undefined && (
          <span className="ofs-timeline-from">from outside: {from}</span>
        )}
      </div>
    </>
  );
}

/**
 * What happened, a row for each time, in the order given: oldest first, so that a row that
 * arrives is added at the end and moves no other. Only the rows in view are in the document.
 */
export function Timeline(props: {
  readonly label: string;
  readonly rows: readonly TimelineRow[];
  readonly state?: DataState;
  /** How many rows to hold the height of while they load; the whole list's without it. */
  readonly holds?: number;
  /** Why there may be no rows. */
  readonly empty?: string;
}) {
  const { label, rows, state = READY, empty = "Nothing has happened" } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const [rowHeight] = useState(() => tokenPx("size-row"));
  const list = useVirtualizer({
    count: state.kind === "ready" ? rows.length : 0,
    getScrollElement: () => scroller.current,
    getItemKey: (index) => rows[index]?.id ?? index,
    // Until a row is drawn and measured: a text may take more than one line.
    estimateSize: () => rowHeight,
    overscan: 4,
  });
  const none = state.kind !== "ready" || rows.length === 0;
  const held =
    props.holds === undefined
      ? "var(--ofs-size-list)"
      : `calc(${props.holds} * var(--ofs-size-row))`;
  return (
    // Focusable, so the keyboard can scroll it.
    <div
      ref={scroller}
      className="ofs-timeline"
      role="region"
      aria-label={label}
      aria-busy={state.kind === "loading"}
      tabIndex={0}
    >
      {none ? (
        <p
          className="ofs-timeline-none"
          style={{ height: state.kind === "loading" ? held : undefined }}
        >
          <InPlace state={state} empty={empty} />
        </p>
      ) : (
        <ol style={{ height: list.getTotalSize() }}>
          {list.getVirtualItems().map(({ key, index, start }) => {
            const row = rows[index];
            return (
              row && (
                <li
                  key={key}
                  ref={list.measureElement}
                  data-index={index}
                  aria-setsize={rows.length}
                  aria-posinset={index + 1}
                  style={{ transform: `translateY(${start}px)` }}
                >
                  <Entry row={row} />
                </li>
              )
            );
          })}
        </ol>
      )}
    </div>
  );
}
