/** One attempt of a stage in the list of what happened: how it ended, and where its time went. */
import { type ReactNode, useId, useState } from "react";
import {
  AttemptTime,
  TimeArrow,
  TimeKinds,
  type TimePart,
} from "./elapsed.tsx";
import type { LineFact } from "./line-facts.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { SaysMore } from "./says-more.tsx";
import "./stage-list.css";

/** How one worker of a stage, or one attempt, ended. */
export type WorkEnd = "done" | "fail" | "run" | "paused";

const WORK_ICON = {
  done: "check",
  fail: "cross",
  paused: "power",
} satisfies Record<Exclude<WorkEnd, "run">, RecordIconName>;

const WorkMark = ({ end }: { readonly end: WorkEnd }) =>
  end === "run" ? (
    <span className="ofs-stage-live" />
  ) : (
    <RecordIcon name={WORK_ICON[end]} />
  );

/** Where the time of an attempt went. */
export interface AttemptSpent {
  readonly parts: readonly TimePart[];
  /** The same kinds, the longest first. */
  readonly longest: readonly TimePart[];
  /** Of the longest attempt beside it, from 0 to 100. */
  readonly share: number;
}

/** The line of an attempt that opens to the kinds of its time. */
function AttemptHead(props: {
  readonly spent: AttemptSpent | undefined;
  readonly children: ReactNode;
}) {
  const { spent, children } = props;
  const [open, setOpen] = useState(false);
  if (spent === undefined || spent.parts.length === 0)
    return <div className="ofs-stage-attempt-head">{children}</div>;
  return (
    <>
      <button
        type="button"
        className="ofs-stage-attempt-head"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <TimeArrow />
        {children}
      </button>
      {open && (
        <div className="ofs-stage-attempt-kinds">
          <TimeKinds parts={spent.longest} />
        </div>
      )}
    </>
  );
}

export interface AttemptOutput {
  readonly open: boolean;
  readonly onTurn: () => void;
  /** Undefined until it is read. */
  readonly text: string | undefined;
  /** Under it, or in its place: that it is loading, or that this is its beginning. */
  readonly note?: string | undefined;
}

function Output(props: AttemptOutput & { readonly attempt: number }) {
  const { attempt, open, onTurn, text, note } = props;
  const id = useId();
  const label = `Output of attempt ${attempt}`;
  return (
    <>
      <button
        type="button"
        className="ofs-stage-attempt-turn"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={onTurn}
      >
        Output
        <span className="kit-spoken"> of attempt {attempt}</span>
        <RecordIcon name="more" />
      </button>
      {open && (
        <div id={id} className="ofs-stage-attempt-output">
          {text !== undefined && (
            // It scrolls by itself, so the keyboard reaches it.
            <pre aria-label={label} tabIndex={0}>
              {text}
            </pre>
          )}
          {note !== undefined && <p>{note}</p>}
        </div>
      )}
    </>
  );
}

/**
 * One attempt of a stage: its number, how it ended and how long it took, and under that what the
 * log says of its end, and what its check printed where that is kept.
 */
export const AttemptLine = (props: {
  readonly attempt: number;
  readonly end: WorkEnd;
  /** How it ended, in two or three words. */
  readonly words: string;
  readonly took?: string | undefined;
  /** With it the line has a bar of its time, and opens to its kinds. */
  readonly spent?: AttemptSpent | undefined;
  /** A command or an identifier the detail begins with. */
  readonly code?: string | undefined;
  readonly detail?: string | undefined;
  /** What else is known of its end, for the card of the detail. */
  readonly facts?: readonly LineFact[] | undefined;
  /** What its check printed, under a button that opens and closes it. */
  readonly output?: AttemptOutput | undefined;
}) => (
  <li className="ofs-stage-attempt" data-end={props.end}>
    <AttemptHead spent={props.spent}>
      <WorkMark end={props.end} />
      <b>Attempt {props.attempt}</b>{" "}
      <span className="ofs-stage-attempt-words">{props.words}</span>{" "}
      {props.spent !== undefined && (
        <AttemptTime parts={props.spent.parts} share={props.spent.share} />
      )}{" "}
      {props.took !== undefined && (
        <span className="ofs-stage-attempt-took">{props.took}</span>
      )}
    </AttemptHead>
    {(props.code !== undefined || props.detail !== undefined) && (
      <p className="ofs-stage-attempt-detail">
        {props.code !== undefined && <code>{props.code}</code>}
        <SaysMore facts={props.facts}>{props.detail}</SaysMore>
      </p>
    )}
    {props.output !== undefined && (
      <Output attempt={props.attempt} {...props.output} />
    )}
  </li>
);
