/**
 * What a task changed, in the place of its timeline: a card of its commits, each of which opens to
 * the files it changed, and a card of the files with the lines put in and taken away. A count of
 * lines is drawn only where one was given.
 */
import { type ReactNode, useId, useState } from "react";
import "./commits.css";
import { FileName } from "./file-name.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

export interface Lines {
  readonly added: number;
  readonly removed: number;
}

/** How many lines were put in and taken away, each in its colour. */
export const LineCounts = ({ added, removed }: Lines) => (
  <span className="ofs-lines">
    <span data-kind="added">
      +{added}
      <span className="kit-spoken"> lines put in</span>
    </span>{" "}
    <span data-kind="removed">
      −{removed}
      <span className="kit-spoken"> lines taken away</span>
    </span>
  </span>
);

/** A card of rows under a head, with what is to be said of all of them at the head's end. */
export const ChangeCard = (props: {
  readonly title: string;
  /** What the rows come to: how many, and their lines. */
  readonly note?: ReactNode;
  /** Its rows. */
  readonly children?: ReactNode;
  /** Said under the rows: what they are not, and where they are from. */
  readonly said?: readonly string[];
}) => (
  <div className="ofs-commits">
    <div className="ofs-commits-head">
      <h2>{props.title}</h2>
      {props.note !== undefined && <span>{props.note}</span>}
    </div>
    <div className="ofs-commits-body">
      <ul>{props.children}</ul>
      {props.said?.map((text) => (
        <p key={text}>{text}</p>
      ))}
    </div>
  </div>
);

/** A file that was changed. Its lines are not shown yet: the mark that would open them is off. */
export const FileRow = (props: {
  readonly path: string;
  /** Its path as the way to it (`file-name.tsx`); the path as text without it. */
  readonly name?: ReactNode;
  readonly lines?: Lines | undefined;
}) => (
  <li className="ofs-commits-row">
    <Tooltip text="Not built yet">
      <button
        type="button"
        className="ofs-commits-turn ofs-commits-mark"
        aria-disabled="true"
      >
        <RecordIcon name="more" />
        <span className="kit-spoken">Show the lines of {props.path}</span>
      </button>
    </Tooltip>
    <span className="ofs-commits-path">
      {props.name ?? <FileName text={props.path} />}
    </span>
    {props.lines !== undefined && <LineCounts {...props.lines} />}
  </li>
);

/** A row that says something of the rows that are not there. */
export const RestRow = ({ text }: { readonly text: string }) => (
  <li className="ofs-commits-row" data-rest>
    {text}
  </li>
);

/** One commit: what it is called, where it was made, and, opened, the files it changed. */
export function CommitRow(props: {
  /** Its short id. */
  readonly id: string;
  /** Where it was made, as a way there. */
  readonly made?: ReactNode;
  /** How many files it changed and when, in a line. */
  readonly facts: string;
  /** The way to it on its forge. */
  readonly outside?: ReactNode;
  readonly paths: readonly string[];
  /** How many more files it changed than are listed. */
  readonly more: number;
  /** Open at first, for the workbench. */
  readonly open?: boolean;
}) {
  const [open, setOpen] = useState(props.open === true);
  const list = useId();
  return (
    <li className="ofs-commits-commit">
      <div className="ofs-commits-row">
        <button
          type="button"
          className="ofs-commits-turn"
          aria-expanded={open}
          aria-controls={open ? list : undefined}
          onClick={() => setOpen(!open)}
        >
          <RecordIcon name={open ? "unfold" : "more"} />
          <code>{props.id}</code>
          <span className="kit-spoken">: the files it changed</span>
        </button>
        {props.made !== undefined && (
          <span className="ofs-commits-made">{props.made}</span>
        )}
        <span className="ofs-commits-facts">{props.facts}</span>
        {props.outside !== undefined && (
          <span className="ofs-commits-outside">{props.outside}</span>
        )}
      </div>
      {open && (
        <ul id={list} className="ofs-commits-paths">
          {props.paths.map((path) => (
            <li key={path}>{path}</li>
          ))}
          {props.more > 0 && <li data-rest>and {props.more} more</li>}
        </ul>
      )}
    </li>
  );
}
