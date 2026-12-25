/**
 * The parts of an activity that is long or still going on. What lies between its start and its
 * newest rows is behind two thin strips: close together while it is hidden, with what it holds said
 * between them, and at its two ends while it is shown. In it the tool calls of a turn are one line
 * that opens. The call that is under way is a row of its own, and a button over the page says how
 * much is new while the page stays where a person is reading.
 */
import type { Ref } from "react";
import { RecordIcon } from "./record-icon.tsx";
import "./activity.css";
import "./activity-live.css";

/** One thing the hidden rows hold: `2 commits`; `fail` for what went wrong. */
export interface Held {
  readonly text: string;
  readonly fail?: boolean;
}

/** The middle, hidden: one button, as wide as the card. */
export const HiddenMiddle = (props: {
  /** What a press does: `Load 106 more`. */
  readonly text: string;
  readonly holds: readonly Held[];
  readonly busy?: boolean;
  readonly onOpen: () => void;
  readonly ref?: Ref<HTMLButtonElement> | undefined;
}) => (
  <li className="ofs-middle">
    <button
      ref={props.ref}
      type="button"
      className="ofs-middle-hidden"
      aria-expanded={false}
      aria-busy={props.busy || undefined}
      onClick={props.onOpen}
    >
      <span className="ofs-middle-strip">
        <RecordIcon name="spread" />
      </span>
      <span className="ofs-middle-holds">
        <b>{props.text}</b>
        {props.holds.map(({ text, fail }) => (
          <span key={text} data-tone={fail ? "fail" : undefined}>
            {text}
          </span>
        ))}
      </span>
      <span className="ofs-middle-strip">
        <RecordIcon name="spread" />
      </span>
    </button>
  </li>
);

/** A thin strip at an end of what is open, as wide as it, which closes it. */
export const GatherStrip = (props: {
  /** What a press closes, and from where. */
  readonly label: string;
  readonly title: string;
  readonly onClose: () => void;
  readonly ref?: Ref<HTMLButtonElement> | undefined;
}) => (
  <button
    ref={props.ref}
    type="button"
    className="ofs-middle-strip"
    aria-expanded
    aria-label={props.label}
    title={props.title}
    onClick={props.onClose}
  >
    <RecordIcon name="gather" />
  </button>
);

/** One end of the middle while it is shown. Either end hides it. */
export const MiddleEnd = (props: {
  readonly end: "top" | "bottom";
  readonly onClose: () => void;
  readonly ref?: Ref<HTMLButtonElement> | undefined;
}) => (
  <li className="ofs-middle">
    <GatherStrip
      ref={props.ref}
      label={`Hide the middle, from its ${props.end}`}
      title="Hide the middle"
      onClose={props.onClose}
    />
  </li>
);

/** The tool calls of one turn, as one line that opens. */
export const CallsLine = (props: {
  /** `38 tool calls`, and of what: `in turn 1`. */
  readonly text: string;
  readonly of: string;
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
}) => (
  <li className="ofs-calls">
    <button
      type="button"
      className="ofs-calls-line"
      aria-expanded={props.open}
      onClick={() => props.onOpen(!props.open)}
    >
      <RecordIcon name="more" />
      {props.text} <span>{props.of}</span>
    </button>
  </li>
);

/** Over the calls that are listed: the way to the ones before them, or that they are being read. */
export const CallsBefore = (props: {
  readonly text: string;
  readonly onShow?: (() => void) | undefined;
}) => (
  <li className="ofs-calls-before">
    {props.onShow === undefined ? (
      <span role="status">{props.text}</span>
    ) : (
      <button type="button" className="ofs-text-link" onClick={props.onShow}>
        {props.text}
      </button>
    )}
  </li>
);

/** At the end of a row: what shows a text under it. */
export const EndLink = (props: {
  readonly text: string;
  /** What it is of, for who does not see the row it is in. */
  readonly of: string;
  readonly shown: boolean;
  readonly onClick: () => void;
}) => (
  <button
    type="button"
    className="ofs-text-link"
    aria-expanded={props.shown}
    onClick={props.onClick}
  >
    {props.text}
    <span className="kit-spoken"> of {props.of}</span>
  </button>
);

/** The call that is under way. */
export const NowRow = (props: {
  readonly time: string;
  readonly at?: string | undefined;
  readonly what: string;
  /** For how long it has been going on. */
  readonly beside: string;
}) => (
  <li className="ofs-activity-now">
    <time title={props.at}>{props.time}</time>
    <span className="ofs-activity-now-mark" aria-hidden="true">
      <span className="kit-live" data-state="run" />
    </span>
    <span className="ofs-activity-words" data-line="one" title={props.what}>
      <b>Running now</b> <code>{props.what}</code>
    </span>
    <span className="ofs-activity-now-beside">{props.beside}</span>
  </li>
);

/** Over the end of the page: the way to the newest rows, which do not come by themselves. */
export const LatestButton = (props: {
  readonly text: string;
  readonly onClick: () => void;
}) => (
  <div className="ofs-latest">
    <button type="button" onClick={props.onClick}>
      <RecordIcon name="unfold" />
      <span role="status">{props.text}</span>
    </button>
  </div>
);

/** After the last row: whether it is in view tells whether the newest rows are being looked at. */
export const ListEnd = (props: { readonly ref: Ref<HTMLDivElement> }) => (
  <div ref={props.ref} className="ofs-list-end" aria-hidden="true" />
);
