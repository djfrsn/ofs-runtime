/**
 * Lines among the stages of a record (`StageList`) for what stood on its way and stopped nobody: a
 * gate that did not open, a gate a person's earlier approval answered ahead, and a checkpoint the
 * record went past. Each is drawn so that it cannot be taken for a person's answer.
 */
import type { ReactNode } from "react";
import "./gate-lines.css";
import type { LineFact } from "./line-facts.tsx";
import { addressOf, type Place } from "./place.ts";
import { RecordIcon } from "./record-icon.tsx";
import { SaysMore } from "./says-more.tsx";
import { StageName } from "./stage-name.tsx";

/** A gate that was evaluated and stayed closed; the stage it follows and what decided are its card. */
export const ClosedGateLine = (props: {
  readonly name: string;
  /** The stage whose work it stands after, where that is known. */
  readonly after?: string | undefined;
  /** What kept it closed: a command and how it ended, or a worker's reason. */
  readonly how: readonly LineFact[];
}) => {
  const { name, after, how } = props;
  const facts =
    after === undefined
      ? how
      : [{ label: "After", value: <StageName id={after} /> }, ...how];
  return (
    <li className="ofs-gate-line" data-kind="closed">
      <SaysMore facts={facts}>
        <span className="ofs-gate-line-tile">
          <RecordIcon name="hand" />
        </span>
        <code className="ofs-gate-line-name" title={name}>
          {name}
        </code>{" "}
        <span className="ofs-gate-line-word">Not opened</span>
      </SaysMore>
    </li>
  );
};

/** A gate that a person's answer at an earlier gate answered ahead, linked to that answer. */
export const PreApprovedLine = (props: {
  readonly name: string;
  /** The gate whose answer ran past this one: its name in `<code>`, or words. */
  readonly at: ReactNode;
  /** How far that answer sends the record: a checkpoint in `<code>`, or words. */
  readonly to: ReactNode;
  /** The way to that answer, where it is known. */
  readonly answer?: Place | undefined;
}) => (
  <li className="ofs-gate-line" data-kind="preapproved">
    <SaysMore
      facts={[
        { label: "Answered at", value: props.at },
        { label: "Runs to", value: props.to },
      ]}
    >
      <span className="ofs-gate-line-tile">
        <RecordIcon name="hand" />
      </span>
      <code className="ofs-gate-line-name" title={props.name}>
        {props.name}
      </code>{" "}
      <span className="ofs-gate-line-word" data-kind="preapproved">
        <RecordIcon name="link" />
        Pre-approved
      </span>
    </SaysMore>
    {props.answer !== undefined && (
      <a className="ofs-gate-line-more" href={addressOf(props.answer)}>
        <RecordIcon name="send" />
        Show the answer
        <span className="kit-spoken"> that approved {props.name}</span>
      </a>
    )}
  </li>
);

/** A checkpoint the record went past without stopping; why it did not stop is its card. */
export const CheckpointLine = (props: {
  readonly name: string;
  /** Why it went on: "the answer at scoping sent it to ready-for-review". */
  readonly words: ReactNode;
}) => (
  <li className="ofs-checkpoint-line">
    <SaysMore facts={[{ label: "Reason", value: props.words }]}>
      <span className="ofs-checkpoint-line-tile">
        <RecordIcon name="flag" />
      </span>
      <span>Passed checkpoint</span>{" "}
      <code className="ofs-checkpoint-line-name">{props.name}</code>
    </SaysMore>
  </li>
);
