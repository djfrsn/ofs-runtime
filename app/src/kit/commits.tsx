/**
 * The files a task changed, in the place of its timeline: a card with a row for each, with the
 * lines put in and taken away, that opens in place. A count of lines is drawn only where one was
 * given. Its commits are `commit-menu.tsx`.
 */
import { Children, type ReactNode, type Ref, useId } from "react";
import "./commits.css";
import { FileName } from "./file-name.tsx";
import { FoldEnd, LineFold } from "./line-fold.tsx";
import { RecordIcon } from "./record-icon.tsx";

export interface Lines {
  readonly added: number;
  readonly removed: number;
}

/** How many lines were put in and taken away, each in its colour. */
export const LineCounts = (props: {
  /** Left out where the place says only what there is. */
  readonly added: number | undefined;
  readonly removed: number | undefined;
}) => (
  <span className="ofs-lines">
    {props.added !== undefined && (
      <span data-kind="added">
        +{props.added}
        <span className="kit-spoken"> lines put in</span>
      </span>
    )}{" "}
    {props.removed !== undefined && (
      <span data-kind="removed">
        −{props.removed}
        <span className="kit-spoken"> lines taken away</span>
      </span>
    )}
  </span>
);

/** The rows of files, from edge to edge of the card they stand in, and what is said under them. */
export const ChangeRows = (props: {
  readonly said?: readonly string[] | undefined;
  readonly children?: ReactNode;
}) => (
  <div className="ofs-commits-body">
    <ul>{props.children}</ul>
    {props.said?.map((text) => (
      <p key={text}>{text}</p>
    ))}
  </div>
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
  const body = <ChangeRows said={props.said}>{children}</ChangeRows>;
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

/** What became of a file, by the letter git gives it. */
const KINDS = {
  changed: "M",
  added: "A",
  removed: "D",
  renamed: "R",
} as const;

export type FileKind = keyof typeof KINDS;

/** The lines of a file at the end of its row: only a side that has some. */
const RowLines = ({ added, removed }: Lines) =>
  added === 0 && removed === 0 ? null : (
    <LineCounts
      added={added === 0 ? undefined : added}
      removed={removed === 0 ? undefined : removed}
    />
  );

/** A file that was changed. Its arrow, or a click on the row beside the name, opens what is under it. */
export function FileRow(props: {
  readonly path: string;
  /** Its path as the way to it (`file-name.tsx`); the path as text without it. */
  readonly name?: ReactNode;
  /** What became of it, where the list says. */
  readonly kind?: FileKind | undefined;
  readonly lines?: Lines | undefined;
  /** It has no lines: said in their place. */
  readonly binary?: boolean | undefined;
  readonly open: boolean;
  readonly onTurn: () => void;
  /** The button that opens it: the focus returns there from what is under it. */
  readonly turn?: Ref<HTMLButtonElement>;
  /** What is under it while it is open. */
  readonly children?: ReactNode;
}) {
  const { path, kind, lines, open } = props;
  const under = useId();
  return (
    <li>
      <div className="ofs-commits-row">
        <button
          type="button"
          ref={props.turn}
          className="ofs-commits-turn"
          aria-expanded={open}
          aria-controls={open ? under : undefined}
          onClick={props.onTurn}
        >
          <RecordIcon name="more" />
          <span className="kit-spoken">Show the lines of {path}</span>
        </button>
        {kind !== undefined && (
          <span className="ofs-commits-kind" data-kind={kind} title={kind}>
            <span aria-hidden="true">{KINDS[kind]}</span>
            <span className="kit-spoken">{kind}: </span>
          </span>
        )}
        <span className="ofs-commits-path">
          {props.name ?? <FileName text={path} parted />}
        </span>
        {props.binary === true ? (
          <span className="ofs-commits-binary">Binary</span>
        ) : (
          lines !== undefined && <RowLines {...lines} />
        )}
      </div>
      {open && (
        <div id={under} className="ofs-commits-under">
          {props.children}
        </div>
      )}
    </li>
  );
}

/** A row that says something of the rows that are not there. */
export const RestRow = ({ text }: { readonly text: string }) => (
  <li className="ofs-commits-row" data-rest>
    {text}
  </li>
);
