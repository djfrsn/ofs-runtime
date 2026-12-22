/** A plain list of things that wait or happened: one line each, which leads to the thing. */
import { agoText, timeText } from "./format.ts";
import "./link-list.css";
import { addressOf, type Place } from "./place.ts";
import { StateWord, type Tone } from "./state-word.tsx";
import { ValueView } from "./value.tsx";

export interface LinkRow {
  readonly id: string;
  readonly to: Place;
  readonly text: string;
  readonly status: { readonly tone: Tone; readonly word: string };
  /** What it belongs to. */
  readonly of: string;
  /** Since when; null where nobody recorded it. */
  readonly at: string | null;
}

function Since(props: { readonly at: string | null; readonly now: string }) {
  const { at, now } = props;
  if (at === null) return <ValueView value={{ type: "time", at }} />;
  return (
    <time dateTime={at} title={timeText(at)}>
      {agoText(at, now)}
    </time>
  );
}

/**
 * The rows in the order given, each cut to one line with its whole text as the title. It is as high
 * as its rows up to the height of a list, and scrolls from there. Without a row it is one line, as
 * high as a row.
 */
export function LinkList(props: {
  /** What the rows are; the list's accessible name. */
  readonly label: string;
  readonly rows: readonly LinkRow[];
  /** The moment the rows are of: how long ago is counted from it. */
  readonly now: string;
  /** Why there may be no rows. */
  readonly empty: string;
}) {
  const { label, rows, now, empty } = props;
  if (rows.length === 0) return <p className="ofs-rows-none">{empty}</p>;
  return (
    <ul className="ofs-rows" aria-label={label}>
      {rows.map(({ id, to, text, status, of, at }) => (
        <li key={id}>
          <a className="ofs-rows-link" href={addressOf(to)}>
            <span className="ofs-rows-text" title={text}>
              {text}
            </span>{" "}
            <span className="ofs-rows-status" title={status.word}>
              <StateWord tone={status.tone} word={status.word} />
            </span>{" "}
            <span className="ofs-rows-of" title={of}>
              {of}
            </span>{" "}
            <span className="ofs-rows-since">
              <Since at={at} now={now} />
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
