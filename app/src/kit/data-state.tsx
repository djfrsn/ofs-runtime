/**
 * What is shown when there is not simply the data: over a whole view, or in one line inside a part
 * (`InPlace`). Every view and every part uses these.
 */
import type { ReactNode } from "react";
import "./data-state.css";
import { Badge, StatusPill } from "./pill.tsx";
import { StateMark } from "./state-mark.tsx";

/** What a part that is filled with data has to show: its data, or that it has none yet. */
export type DataState =
  | { readonly kind: "ready" }
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string };

export const READY: DataState = { kind: "ready" };

/** That something is awaited: the mark of a run, which pulses, and the words. */
export const LoadingWord = (props: { readonly label: string }) => (
  <span className="kit-loading-word">
    <StateMark state="run" live />
    {props.label}
  </span>
);

/** Not here yet. It is exactly as large as `sizedBy`, so what arrives moves nothing. */
export function Loading(props: {
  /** What is awaited: "Loading the tasks". */
  readonly label: string;
  /** The content's own components with any text in them: laid out, not drawn and not read. */
  readonly sizedBy: ReactNode;
}) {
  return (
    <div className="kit-loading">
      <div className="kit-loading-size" aria-hidden="true" inert>
        {props.sizedBy}
      </div>
      <p role="status" className="kit-loading-said">
        <LoadingWord label={props.label} />
      </p>
    </div>
  );
}

const errorPill = <StatusPill state="fail" word="Error" />;

/** The line in place of a part's data: that it is loading, what went wrong, or why there is none. */
export function InPlace(props: {
  readonly state: DataState;
  readonly empty: string;
}) {
  const { state, empty } = props;
  return (
    <span className="kit-in-place">
      {state.kind === "ready" && empty}
      {state.kind === "loading" && <LoadingWord label="Loading" />}
      {state.kind === "error" && (
        <>
          {errorPill}
          <span>{state.message}</span>
        </>
      )}
    </span>
  );
}

interface NoticeText {
  /** What is so, in a sentence. */
  readonly what: string;
  /** What a person can do, or what happens next. */
  readonly next: string;
  /** A control that does it. */
  readonly action?: ReactNode;
}

function Notice(
  props: NoticeText & { readonly role?: "alert"; readonly word?: ReactNode },
) {
  const { what, next, action, role, word } = props;
  return (
    <div className="kit-notice" role={role}>
      {word}
      <p className="kit-notice-what">{what}</p>
      <p className="kit-notice-next">{next}</p>
      {action}
    </div>
  );
}

/** There is data, and it holds nothing: `what` says why. */
export const Empty = (props: NoticeText) => <Notice {...props} />;

/** Where the data comes from does not answer, and there is none from before. */
export const Unavailable = (props: NoticeText) => (
  <Notice {...props} word={<Badge text="Unavailable" />} />
);

/** Something went wrong here. */
export const ErrorNotice = (props: NoticeText) => (
  <Notice {...props} role="alert" word={errorPill} />
);

const WHEN = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "medium",
});

/** The last good data, still shown, with a line over it that says how old it is. */
export function Stale(props: {
  /** When the data below was right. */
  readonly lastGood: Date;
  readonly children: ReactNode;
}) {
  const { lastGood, children } = props;
  return (
    <div>
      <p className="kit-stale">
        <Badge text="Stale" />
        <span>
          Last good data:{" "}
          <time className="kit-stale-time" dateTime={lastGood.toISOString()}>
            {WHEN.format(lastGood)}
          </time>
        </span>
      </p>
      {children}
    </div>
  );
}
