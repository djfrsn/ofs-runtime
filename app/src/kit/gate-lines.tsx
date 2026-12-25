/**
 * Lines among the stages of a record (`StageList`) for what stood on its way and stopped nobody: a
 * gate that did not open, a gate a person's earlier approval answered ahead, and a checkpoint the
 * record went past. Each is drawn so that it cannot be taken for a person's answer.
 */
import type { ReactNode } from "react";
import "./gate-lines.css";
import { addressOf, type Place } from "./place.ts";
import { RecordIcon } from "./record-icon.tsx";
import { StageName } from "./stage-name.tsx";

/** A gate that was evaluated and stayed closed: its name, the stage it follows, and what decided. */
export const ClosedGateLine = (props: {
  readonly name: string;
  /** The stage whose work it stands after, where that is known. */
  readonly after?: string | undefined;
  /** What kept it closed, after "Not opened": a command and how it ended, or a worker's reason. */
  readonly how: ReactNode;
}) => (
  <li className="ofs-gate-line" data-kind="closed">
    <span className="ofs-gate-line-tile">
      <RecordIcon name="hand" />
    </span>
    <code className="ofs-gate-line-name" title={props.name}>
      {props.name}
    </code>
    {props.after !== undefined && (
      <span>
        after <StageName id={props.after} />
      </span>
    )}
    <span className="ofs-gate-line-word">Not opened</span>
    <span className="ofs-gate-line-how">· {props.how}</span>
  </li>
);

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
    <span className="ofs-gate-line-tile">
      <RecordIcon name="hand" />
    </span>
    <code className="ofs-gate-line-name" title={props.name}>
      {props.name}
    </code>
    <span className="ofs-gate-line-word" data-kind="preapproved">
      <RecordIcon name="link" />
      Pre-approved
    </span>
    <span className="ofs-gate-line-how">
      by the answer at {props.at} · task to {props.to}
    </span>
    {props.answer !== undefined && (
      <a className="ofs-gate-line-more" href={addressOf(props.answer)}>
        <RecordIcon name="send" />
        Show the answer
        <span className="kit-spoken"> that approved {props.name}</span>
      </a>
    )}
  </li>
);

/** A checkpoint the record went past without stopping, and why it did not stop. */
export const CheckpointLine = (props: {
  readonly name: string;
  /** Why it went on: "kept going: the answer at scoping sent it to ready-for-review". */
  readonly words: ReactNode;
}) => (
  <li className="ofs-checkpoint-line">
    <span className="ofs-checkpoint-line-tile">
      <RecordIcon name="flag" />
    </span>
    <span>Passed checkpoint</span>
    <code className="ofs-checkpoint-line-name">{props.name}</code>
    <span>· {props.words}</span>
  </li>
);
