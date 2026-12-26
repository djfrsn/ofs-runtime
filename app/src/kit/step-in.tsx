/**
 * What somebody did to a record from outside, as a card among the rows of what happened
 * (`StageList`): what it was; who did it and when are in its card, and under it once it is opened,
 * with the words they left. Every text is drawn as plain text: it comes from a log anybody may have
 * written to.
 */
import type { ReactNode } from "react";
import { firstWords } from "./first-words.ts";
import { type LineFact, LineFacts } from "./line-facts.tsx";
import { LineFold } from "./line-fold.tsx";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { SaysMore } from "./says-more.tsx";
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
  readonly who: { readonly kind: FaceKind; readonly words: string };
  readonly when: string;
  /** The whole time, for the title of `when`. */
  readonly at?: string;
  /** What else is known of it, as the commit it is about. */
  readonly facts?: readonly LineFact[];
  /** The words that were left, of which the card has the first. */
  readonly first?: string | undefined;
  /** Open at first. */
  readonly open?: boolean;
  /** What the line opens to. Without it there is nothing to open. */
  readonly children?: ReactNode;
}) => {
  const { icon, title, good, who, when, at, first, children } = props;
  const { facts = [] } = props;
  const open = props.open === true;
  const tile = (
    <span
      className="ofs-step-in-tile"
      data-good={good === true ? true : undefined}
    >
      <RecordIcon name={icon} />
    </span>
  );
  const known: readonly LineFact[] = [
    {
      label: "By",
      value: (
        <span className="ofs-step-in-who">
          <Face kind={who.kind} name={who.words} />
          <span>{who.words}</span>
        </span>
      ),
    },
    { label: "When", value: <span title={at}>{when}</span> },
    ...facts,
  ];
  const card =
    first === undefined
      ? known
      : [...known, { label: "Words", value: firstWords(first) }];
  return (
    <li className="ofs-step-in">
      {children === undefined ? (
        <div className="ofs-step-in-head">
          <SaysMore facts={card}>
            {tile}
            <b>{title}</b>
          </SaysMore>
        </div>
      ) : (
        <LineFold
          look="card"
          lead={tile}
          title={title}
          facts={card}
          open={open}
        >
          <LineFacts facts={known} />
          {children}
        </LineFold>
      )}
    </li>
  );
};
