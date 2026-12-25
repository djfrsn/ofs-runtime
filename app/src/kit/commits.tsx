/**
 * What a task changed, in the place of its timeline: a card of its commits, each of which opens to
 * the files it changed, and a card of the files with the lines put in and taken away. A count of
 * lines is drawn only where one was given.
 */
import { Children, type ReactNode } from "react";
import "./commits.css";
import { FileName } from "./file-name.tsx";
import { FoldEnd, LineFold } from "./line-fold.tsx";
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
export function ChangeCard(props: {
  readonly title: string;
  /** What the rows come to: how many, and their lines. */
  readonly note?: ReactNode;
  /** Its rows. Without any the head is no line that folds: there is nothing to put away. */
  readonly children?: ReactNode;
  /** Said under the rows: what they are not, and where they are from. */
  readonly said?: readonly string[];
  /** Open at first, for the workbench. */
  readonly open?: boolean;
}) {
  const { title, note, children } = props;
  const body = (
    <div className="ofs-commits-body">
      <ul>{children}</ul>
      {props.said?.map((text) => (
        <p key={text}>{text}</p>
      ))}
    </div>
  );
  return (
    <div className="ofs-commits">
      {Children.count(children) === 0 ? (
        <>
          <div className="ofs-commits-head">
            <h2>{title}</h2>
            {note !== undefined && <span>{note}</span>}
          </div>
          {body}
        </>
      ) : (
        <LineFold
          look="card"
          title={title}
          level={2}
          open={props.open === true}
          {...(note !== undefined && {
            says: (
              <FoldEnd>
                <span>{note}</span>
              </FoldEnd>
            ),
          })}
        >
          {body}
        </LineFold>
      )}
    </div>
  );
}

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
export const CommitRow = (props: {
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
}) => (
  <li className="ofs-commits-commit">
    <LineFold
      title={props.id}
      mono
      open={props.open === true}
      says={
        <>
          {props.made}
          <FoldEnd>
            <span>{props.facts}</span>
            {props.outside}
          </FoldEnd>
        </>
      }
    >
      <ul className="ofs-commits-paths">
        {props.paths.map((path) => (
          <li key={path}>{path}</li>
        ))}
        {props.more > 0 && <li data-rest>and {props.more} more</li>}
      </ul>
    </LineFold>
  </li>
);
