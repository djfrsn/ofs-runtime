/**
 * Records, a row each, one of them open in place: what it is and what stands behind it, its state in
 * words, where it is kept and since when, and under an open row the record itself.
 */
import { Collapsible } from "@base-ui/react/collapsible";
import type { ReactNode } from "react";
import { agoText, timeText } from "./format.ts";
import { Icon, type IconName } from "./icon.tsx";
import { Badge, StatusPill } from "./pill.tsx";
import "./record-list.css";
import type { State } from "./state-mark.tsx";
import { Swap } from "./swap.tsx";

export interface RecordRow {
  readonly id: string;
  /** What kind of thing it is, on the tile before its name. */
  readonly icon: IconName;
  readonly title: string;
  /** One line under the title: what stands behind it. */
  readonly line: string;
  /** Its state in words, with the state's mark; `none` for a word that is no state. */
  readonly state?:
    | {
        readonly state: State | "none";
        readonly word: string;
        /** More of it, as the title of the word. */
        readonly detail?: string | undefined;
      }
    | undefined;
  /** Where it is kept: an icon, and the words that say it. */
  readonly where?:
    | { readonly icon: IconName; readonly text: string }
    | undefined;
  /** Since when; null where nobody recorded it. */
  readonly at: string | null;
}

const OPENS = [
  { id: "open", label: "Open" },
  { id: "close", label: "Close" },
];

function Since(props: { readonly at: string | null; readonly now: string }) {
  const { at, now } = props;
  if (at === null) return <span className="ofs-record-at">not recorded</span>;
  return (
    <time className="ofs-record-at" dateTime={at} title={timeText(at)}>
      {agoText(at, now)}
    </time>
  );
}

function StateOf({ state }: { readonly state: RecordRow["state"] }) {
  if (state === undefined) return null;
  if (state.state === "none") return <Badge text={state.word} />;
  const { detail } = state;
  return (
    <StatusPill
      bare
      state={state.state}
      word={state.word}
      {...(detail !== undefined && { detail })}
    />
  );
}

function Record(props: {
  readonly row: RecordRow;
  readonly now: string;
  readonly open: boolean;
  /** Whether a row of the list says where it is kept: then each has the place for it. */
  readonly places: boolean;
  readonly onOpen: (id: string | undefined) => void;
  readonly children: ReactNode;
}) {
  const { row, now, open, onOpen } = props;
  const { icon, title, line, state, where, at } = row;
  return (
    <Collapsible.Root
      render={<li />}
      className="ofs-record"
      open={open}
      onOpenChange={(next) => onOpen(next ? row.id : undefined)}
    >
      <Collapsible.Trigger className="ofs-record-row">
        <span className="ofs-record-tile" aria-hidden="true">
          <Icon name={icon} />
        </span>
        <span className="ofs-record-words">
          <span className="ofs-record-title" title={title}>
            {title}
          </span>{" "}
          <span className="ofs-record-line" title={line}>
            {line}
          </span>
        </span>{" "}
        <span className="ofs-record-facts">
          <StateOf state={state} />{" "}
          <span className="ofs-record-opens">
            <Swap shown={open ? "close" : "open"} choices={OPENS} />
          </span>{" "}
          {props.places && (
            <span className="ofs-record-where" title={where?.text}>
              {where !== undefined && (
                <>
                  <Icon name={where.icon} />
                  <span className="kit-spoken">{where.text}</span>
                </>
              )}
            </span>
          )}{" "}
          <Since at={at} now={now} />
          <span className="ofs-record-arrow">
            <Icon name="next" />
          </span>
        </span>
      </Collapsible.Trigger>
      <Collapsible.Panel className="ofs-record-body">
        {props.children}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

/**
 * The rows in the order given. At most one is open, and the caller holds which, so an address can
 * name it; `record` is what stands under that one.
 */
export function RecordList(props: {
  /** What the rows are; the list's accessible name. */
  readonly label: string;
  readonly rows: readonly RecordRow[];
  /** The moment the rows are of: how long ago is counted from it. */
  readonly now: string;
  /** What stands there without a row. */
  readonly empty: string;
  /** The id of the row that is open. */
  readonly open: string | undefined;
  readonly onOpen: (id: string | undefined) => void;
  /** The record of the open row. */
  readonly record: ReactNode;
}) {
  const { label, rows, now, empty, open, onOpen, record } = props;
  if (rows.length === 0) return <p className="ofs-records-none">{empty}</p>;
  const places = rows.some(({ where }) => where !== undefined);
  return (
    <ul className="ofs-records" aria-label={label}>
      {rows.map((row) => (
        <Record
          key={row.id}
          row={row}
          now={now}
          open={row.id === open}
          places={places}
          onOpen={onOpen}
        >
          {row.id === open && record}
        </Record>
      ))}
    </ul>
  );
}
