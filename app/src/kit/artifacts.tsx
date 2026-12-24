/**
 * What a task was given and what it left, as one list in the column beside it: each kind under its
 * name with how many there are, and each thing one line that leads to it.
 */
import type { ReactNode } from "react";
import "./artifacts.css";
import { addressOf } from "./place.ts";
import { RecordIcon } from "./record-icon.tsx";

/** What a task left, in the column beside it: its entries, and under them a note of the rest. */
export const ArtifactList = (props: {
  readonly note?: string;
  readonly children?: ReactNode;
}) => (
  <div className="ofs-artifacts">
    {props.children}
    {props.note !== undefined && <p>{props.note}</p>}
  </div>
);

/** The name of a group of them, and how many it has. */
export const ArtifactsHead = (props: {
  readonly text: string;
  readonly count: number;
}) => (
  <h2 className="ofs-artifacts-head">
    {props.text}
    <span>{props.count}</span>
  </h2>
);

/** A document among them: it opens in the page. */
export const DocumentEntry = (props: {
  readonly title: string;
  /** What it is and who gave it, in a line. */
  readonly text: string;
  /** Drawn as a page, or as text. */
  readonly look: "page" | "text";
  /** It is the one that is open in the page. */
  readonly open?: boolean;
  /** Its address in the control room. */
  readonly to: string;
}) => (
  <a
    className="ofs-artifact"
    aria-current={props.open === true ? "true" : undefined}
    href={addressOf({ kind: "inside", path: props.to })}
  >
    <span className="ofs-artifact-tile" data-look={props.look}>
      <RecordIcon name={props.look === "page" ? "grid" : "file"} />
    </span>
    <span className="ofs-artifact-words">
      <span title={props.title}>{props.title}</span>
      <span>{props.text}</span>
    </span>
  </a>
);

/** A file a stage listed that could not be kept: nothing to open, only why. */
export const LeftOutEntry = (props: {
  readonly path: string;
  readonly stage: string;
  readonly reason: string;
}) => (
  <div className="ofs-artifact-left-out">
    <span>{props.path}</span>
    <span>
      not attached by {props.stage}: {props.reason}
    </span>
  </div>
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
      <span className="ofs-artifact-tile">
        <RecordIcon name="trigger" />
      </span>
      <span className="ofs-artifact-words">
        <span title={props.title}>
          #{props.number} {props.title}
        </span>
        <span>{props.text}</span>
      </span>
    </>
  );
  if (address === undefined) return <div className="ofs-artifact">{words}</div>;
  return (
    <a
      className="ofs-artifact"
      href={address}
      target="_blank"
      rel="noopener noreferrer"
    >
      {words}
      <span className="kit-spoken"> (opens in a new tab)</span>
    </a>
  );
}
