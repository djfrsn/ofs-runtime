/**
 * Things that wait, a row each: the mark of its state, its name, its state in words, where it
 * stands and how it began, and the button that acts on it.
 */
import type { ReactElement } from "react";
import { NotBuiltYet } from "./button.tsx";
import { agoText, timeText } from "./format.ts";
import "./link-list.css";
import { Badge, Chip, StatusPill } from "./pill.tsx";
import { addressOf, type Place } from "./place.ts";
import { PullNamed, type ShownPull } from "./pull-mark.tsx";
import { type State, StateMark } from "./state-mark.tsx";
import { type Titled, TitleLink } from "./title.tsx";

export interface LinkRow extends Titled {
  readonly id: string;
  readonly to: Place;
  readonly state: State;
  /** The state's word. */
  readonly word: string;
  /** What exactly it waits for: the title of the state. */
  readonly detail: string;
  /** An identifier that says where in the work it stands. */
  readonly place?:
    | { readonly text: string; readonly detail?: string | undefined }
    | undefined;
  /** How it came to be, in a word, and more of that as the word's title. */
  readonly start?:
    | { readonly text: string; readonly detail: string }
    | undefined;
  /** Its pull request, which leads to the forge. */
  readonly pull?: ShownPull | undefined;
  /** What it belongs to; without it where every row belongs to the same. */
  readonly of?: string | undefined;
  /** Since when; null where nobody recorded it. */
  readonly at: string | null;
  /** The label of its button, which is off, not built yet, unless the list is given one that works. */
  readonly action: string;
}

function Since(props: { readonly at: string | null; readonly now: string }) {
  const { at, now } = props;
  if (at === null) return <span>not recorded</span>;
  return (
    <time dateTime={at} title={timeText(at)}>
      {agoText(at, now)}
    </time>
  );
}

const RowLink = (props: { readonly row: LinkRow; readonly now: string }) => {
  const { to, state, word, detail, place, start } = props.row;
  const { of, at } = props.row;
  return (
    <TitleLink of={props.row} className="ofs-rows-link" href={addressOf(to)}>
      {(title) => (
        <>
          <StateMark state={state} row />
          <span className="ofs-rows-text">{title}</span>{" "}
          <span className="ofs-rows-facts">
            <StatusPill bare state={state} word={word} detail={detail} />{" "}
            {place !== undefined && <Badge mono {...place} />}{" "}
            {start !== undefined && (
              <>
                <Chip text={start.text} detail={start.detail} />{" "}
              </>
            )}
            <span className="ofs-rows-where">
              {of !== undefined && (
                <>
                  <span className="ofs-rows-of" title={of}>
                    {of}
                  </span>
                  <span className="ofs-rows-dot">·</span>
                </>
              )}
              <Since at={at} now={props.now} />
            </span>
          </span>
        </>
      )}
    </TitleLink>
  );
};

/**
 * The rows in the order given. The name gives way to what stands beside it, and is whole in its
 * title. It is as high as its rows up to seven and a half of the wide ones, and scrolls from there.
 */
export function LinkList<Row extends LinkRow>(props: {
  /** What the rows are; the list's accessible name. */
  readonly label: string;
  readonly rows: readonly Row[];
  /** The button of a row that works; undefined for a row whose button is not built yet. */
  readonly act?: (row: Row) => ReactElement | undefined;
  /** The moment the rows are of: how long ago is counted from it. */
  readonly now: string;
  /** What stands there without a row. */
  readonly empty: string;
  /** In a narrow place: what stands beside the name goes under it. */
  readonly narrow?: boolean;
}) {
  const { label, rows, now, empty, narrow } = props;
  if (rows.length === 0) return <p className="ofs-rows-none">{empty}</p>;
  return (
    <ul className="ofs-rows" aria-label={label} data-narrow={narrow}>
      {rows.map((row) => (
        <li key={row.id} className="ofs-rows-one">
          <RowLink row={row} now={now} />
          {row.pull !== undefined && <PullNamed pull={row.pull} />}
          {props.act?.(row) ?? (
            <NotBuiltYet text={row.action} about={row.text} />
          )}
        </li>
      ))}
    </ul>
  );
}
