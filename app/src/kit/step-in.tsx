/**
 * What somebody did to a record from outside, as a card among the rows of what happened
 * (`StageList`): what it was, who did it and when, and the words they left. Every text is drawn as
 * plain text: it comes from a log anybody may have written to.
 */
import type { ReactNode } from "react";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import "./step-in.css";

/** What kind of doer stands behind a name: only a person has a letter. */
export type FaceKind = "person" | "delegate" | "agent" | "runtime";

function Face(props: { readonly kind: FaceKind; readonly name: string }) {
  const { kind, name } = props;
  return (
    <span className="ofs-step-in-face" data-kind={kind} aria-hidden="true">
      {kind === "person" ? (
        [...name].slice(0, 1).join("").toUpperCase()
      ) : (
        <RecordIcon name={kind === "runtime" ? "stage" : "worker"} />
      )}
    </span>
  );
}

/** Text that may be longer than its place takes the keyboard's focus, so it can be scrolled. */
const mayScroll = (text: string) =>
  text.length > 500 || text.split("\n").length > 8;

/** The words somebody left. */
export const StepInWords = (props: {
  readonly text: string;
  /** They are all there is, as of a note. */
  readonly note?: boolean;
}) => (
  <div
    className="ofs-step-in-text ofs-step-in-words"
    data-note={props.note === true ? true : undefined}
    {...(mayScroll(props.text) && {
      role: "group",
      "aria-label": "The words that were left",
      tabIndex: 0,
    })}
  >
    {props.text}
  </div>
);

/** A sentence of the control room about it, with identifiers as `code`. */
export const StepInText = (props: { readonly children: ReactNode }) => (
  <p className="ofs-step-in-text">{props.children}</p>
);

/** What was found of the work: what it is with what became of it, and a quieter line under it. */
export const StepInFound = (props: {
  readonly what: ReactNode;
  /** At the end of the line, as something good. */
  readonly result?: string;
  readonly about?: ReactNode;
}) => (
  <div className="ofs-step-in-found">
    <div>
      <span>{props.what}</span>
      {props.result !== undefined && <strong>{props.result}</strong>}
    </div>
    {props.about !== undefined && <p>{props.about}</p>}
  </div>
);

export const StepInLine = (props: {
  readonly icon: RecordIconName;
  readonly title: string;
  /** It settled the record: its tile is green. */
  readonly good?: boolean;
  /** The state it gave the record, as a pill: `PlainPill`. */
  readonly pill?: ReactNode;
  readonly who: { readonly kind: FaceKind; readonly words: string };
  readonly when: string;
  /** The whole time, for the title of `when`. */
  readonly at?: string;
  readonly children?: ReactNode;
}) => {
  const { icon, title, good, pill, who, when, at, children } = props;
  return (
    <li className="ofs-step-in" data-good={good === true ? true : undefined}>
      <span className="ofs-step-in-tile">
        <RecordIcon name={icon} />
      </span>
      <div className="ofs-step-in-body">
        <div className="ofs-step-in-head">
          <b>{title}</b>
          {pill}
          <span className="ofs-step-in-who">
            <Face kind={who.kind} name={who.words} />
            <span title={at}>
              by {who.words} · {when}
            </span>
          </span>
        </div>
        {children}
      </div>
    </li>
  );
};
