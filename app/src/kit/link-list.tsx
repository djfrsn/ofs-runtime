/** Things that wait, a row each: what it is, how it stands, and the button that will act on it. */
import { NotBuiltYet } from "./button.tsx";
import { agoText, timeText } from "./format.ts";
import "./link-list.css";
import { Badge, StatusPill } from "./pill.tsx";
import { addressOf, type Place } from "./place.ts";
import { type State, StateMark } from "./state-mark.tsx";

export interface LinkRow {
  readonly id: string;
  readonly to: Place;
  readonly text: string;
  readonly state: State;
  /** The state's word. */
  readonly word: string;
  /** What exactly it waits for: the title of the state. */
  readonly detail: string;
  /** An identifier that says where in the work it stands. */
  readonly place?: string | undefined;
  /** What it belongs to. */
  readonly of: string;
  /** Since when; null where nobody recorded it. */
  readonly at: string | null;
  /** The label of its button, which is not built yet. */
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
  const { to, text, state, word, detail, place, of, at } = props.row;
  return (
    <a className="ofs-rows-link" href={addressOf(to)}>
      <StateMark state={state} large />
      <span className="ofs-rows-text" title={text}>
        {text}
      </span>{" "}
      <span className="ofs-rows-facts">
        <StatusPill state={state} word={word} detail={detail} />{" "}
        {place !== undefined && <Badge mono text={place} />}{" "}
        <span className="ofs-rows-where">
          <span className="ofs-rows-of" title={of}>
            {of}
          </span>
          <span className="ofs-rows-dot">·</span>
          <Since at={at} now={props.now} />
        </span>
      </span>
    </a>
  );
};

/**
 * The rows in the order given. The name gives way to what stands beside it, and is whole in its
 * title. It is as high as its rows up to seven and a half of the wide ones, and scrolls from there.
 */
export function LinkList(props: {
  /** What the rows are; the list's accessible name. */
  readonly label: string;
  readonly rows: readonly LinkRow[];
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
          <NotBuiltYet text={row.action} about={row.text} />
        </li>
      ))}
    </ul>
  );
}
