/**
 * What a pull request says of itself and how its checks stand, in the card of the pull request:
 * its description, folded, then a heading that counts, a row for each check, and what is folded
 * away. A row's time stands in a room of its own, so one that counts on moves nothing beside it.
 */
import { type ReactNode, useId, useState } from "react";
import { addressOf } from "./place.ts";
import "./pull-checks.css";
import { RecordIcon } from "./record-icon.tsx";

/** The description, folded until it is asked for. Without `children` it was not read yet. */
export function PullWords(props: { readonly children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const read = props.children !== undefined;
  const shown = open && read;
  return (
    <>
      <button
        type="button"
        className="ofs-pull-toggle"
        aria-expanded={shown}
        aria-controls={shown ? id : undefined}
        aria-disabled={read ? undefined : "true"}
        onClick={() => setOpen(!open)}
      >
        {shown ? "Hide" : "Show"} PR description
        <RecordIcon name="unfold" />
      </button>
      {shown && (
        <div id={id} className="ofs-pull-words">
          {props.children}
        </div>
      )}
    </>
  );
}

/** The checks: what they are of, how many passed, how old that is, and the rows. */
export const PullChecks = (props: {
  readonly title: string;
  /** How they stand, in few words. A screen reader is told when it changes. */
  readonly tally: string;
  /** The commit they are of and when they were read, at the end of the line. */
  readonly age?: ReactNode;
  readonly children?: ReactNode;
}) => (
  <div className="ofs-pull-checks">
    <p className="ofs-pull-checks-head">
      <b>{props.title}</b>
      <span role="status">{props.tally}</span>
      {props.age !== undefined && (
        <span className="ofs-pull-checks-age">{props.age}</span>
      )}
    </p>
    {props.children}
  </div>
);

/** What a reader must know of the checks before the rows: that they are old, or of another commit. */
export const PullNote = (props: {
  readonly tone: "warn" | "plain";
  readonly children: ReactNode;
}) => (
  <p className="ofs-pull-note" data-tone={props.tone}>
    <RecordIcon name={props.tone === "warn" ? "warning" : "info"} />
    <span>{props.children}</span>
  </p>
);

export type PullCheckLook = "ok" | "fail" | "stopped" | "live" | "wait";

/** The mark of each; what is under way has a light in place of one. */
const MARK = {
  ok: <RecordIcon name="check" />,
  fail: <RecordIcon name="cross" />,
  stopped: <RecordIcon name="cross" />,
  live: <span className="ofs-pull-check-live kit-live" data-state="run" />,
  wait: <RecordIcon name="clock" />,
} satisfies Record<PullCheckLook, ReactNode>;

interface CheckRow {
  /** What tells it from the others of the list, which may have its name. */
  readonly id: string;
  readonly name: string;
  readonly look: PullCheckLook;
  /** Its state, in a word: `Passed`. */
  readonly state: string;
  readonly detail: string;
  /** How long it took, or has taken; empty where nothing says. */
  readonly time: string;
  readonly url?: string | undefined;
}

function CheckName(props: { readonly check: CheckRow }) {
  const { name, url } = props.check;
  const address =
    url === undefined ? undefined : addressOf({ kind: "outside", url });
  if (address === undefined)
    return (
      <code className="ofs-pull-check-name" title={name}>
        {name}
      </code>
    );
  return (
    <a
      className="ofs-pull-check-name"
      href={address}
      title={name}
      target="_blank"
      rel="noopener noreferrer"
    >
      {name}
      <span className="kit-spoken"> (opens in a new tab)</span>
    </a>
  );
}

/** The rows of the checks, in the order they are given. */
export const PullCheckRows = (props: {
  readonly label: string;
  readonly checks: readonly CheckRow[];
}) => (
  <ul className="ofs-pull-check-rows" aria-label={props.label}>
    {props.checks.map((check) => (
      <li key={check.id} className="ofs-pull-check" data-look={check.look}>
        <span className="ofs-pull-check-mark">{MARK[check.look]}</span>
        <span className="ofs-pull-check-words">
          <CheckName check={check} />
          <span className="ofs-pull-check-detail" title={check.detail}>
            {check.detail}
          </span>
        </span>
        <span className="ofs-pull-check-state">{check.state}</span>
        <span className="ofs-pull-check-time">{check.time}</span>
      </li>
    ))}
  </ul>
);

/** Checks that need no look, folded into their count. */
export const PullFold = (props: {
  readonly text: string;
  readonly children: ReactNode;
}) => (
  <details className="ofs-pull-fold">
    <summary>
      {props.text}
      <RecordIcon name="unfold" />
    </summary>
    {props.children}
  </details>
);

/** What a task left, in the column beside it: its entries, and under them a note of the rest. */
export const PullEntries = (props: {
  readonly note: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-pull-entries">
    {props.children}
    <p>{props.note}</p>
  </div>
);

/** The name of a group of them, and how many it has. */
export const EntriesHead = (props: {
  readonly text: string;
  readonly count: number;
}) => (
  <h3 className="ofs-pull-entries-head">
    {props.text}
    <span>{props.count}</span>
  </h3>
);

/** A document among them: it opens in the page. */
export const DocumentEntry = (props: {
  readonly title: string;
  /** What it is and who gave it, in a line. */
  readonly text: string;
  /** Drawn as a page, or as text. */
  readonly look: "page" | "text";
  /** Its address in the control room. */
  readonly to: string;
}) => (
  <a
    className="ofs-pull-entry"
    href={addressOf({ kind: "inside", path: props.to })}
  >
    <span className="ofs-pull-entry-tile" data-look={props.look}>
      <RecordIcon name={props.look === "page" ? "grid" : "file"} />
    </span>
    <span className="ofs-pull-entry-words">
      <span title={props.title}>{props.title}</span>
      <span>{props.text}</span>
    </span>
  </a>
);

/** The pull request among what a task left: one link. */
export function PullEntry(props: {
  readonly number: number;
  readonly title: string;
  /** Its state and its checks, in a line. */
  readonly text: string;
  readonly url: string;
}) {
  const address = addressOf({ kind: "outside", url: props.url });
  const words = (
    <>
      <span className="ofs-pull-entry-tile">
        <RecordIcon name="trigger" />
      </span>
      <span className="ofs-pull-entry-words">
        <span title={props.title}>
          #{props.number} {props.title}
        </span>
        <span>{props.text}</span>
      </span>
    </>
  );
  if (address === undefined)
    return <div className="ofs-pull-entry">{words}</div>;
  return (
    <a
      className="ofs-pull-entry"
      href={address}
      target="_blank"
      rel="noopener noreferrer"
    >
      {words}
      <span className="kit-spoken"> (opens in a new tab)</span>
    </a>
  );
}
