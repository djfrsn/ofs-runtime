/**
 * Lines among the stages of a record (`StageList`) for what stood on its way and stopped nobody: a
 * gate that did not open, a gate a person's earlier approval answered ahead, and a checkpoint the
 * record went past. Each is drawn so that it cannot be taken for a person's answer.
 */
import type { ReactNode } from "react";
import "./gate-lines.css";
import { RecordIcon } from "./record-icon.tsx";
import { StageName } from "./stage-name.tsx";
import { Tooltip } from "./tooltip.tsx";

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
  /** The gate whose answer ran past this one. */
  readonly at: string;
  /** How far that answer sends the record. */
  readonly to: string;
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
      by your answer at <code>{props.at}</code> · task to{" "}
      <code>{props.to}</code>
    </span>
    <Tooltip text="Not built yet">
      <button type="button" className="ofs-gate-line-more" aria-disabled="true">
        <RecordIcon name="send" />
        Show the answer
      </button>
    </Tooltip>
  </li>
);

/** A checkpoint the record went past without stopping, and why it did not stop. */
export const CheckpointLine = (props: {
  readonly name: string;
  /** Why it went on: "kept going: your answer runs to ready-for-review". */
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
