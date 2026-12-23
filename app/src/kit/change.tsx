/**
 * A change to files, as a diff says it: each file with how many lines were put in and taken away,
 * and its hunks line by line, each with its number before and after. What a file holds is text and
 * is drawn as text.
 */
import "./change.css";
import { Icon } from "./icon.tsx";

interface ChangeLine {
  readonly kind: "same" | "removed" | "added";
  readonly before?: number | undefined;
  readonly after?: number | undefined;
  readonly text: string;
}

export interface ChangeFile {
  readonly name: string;
  /** Its name before, for one that was renamed. */
  readonly from?: string | undefined;
  readonly change: "changed" | "added" | "removed" | "renamed";
  readonly added: number;
  readonly removed: number;
  /** Not text: it has no lines to show. */
  readonly binary?: boolean;
  readonly hunks: readonly {
    readonly header: string;
    readonly lines: readonly ChangeLine[];
  }[];
}

const SIGN = { same: "", removed: "−", added: "+" } as const;
/** What a mark says, for who does not see it. */
const SPOKEN = {
  same: "",
  removed: "taken away: ",
  added: "put in: ",
} as const;

const WHAT = {
  changed: undefined,
  added: "new file",
  removed: "removed",
  renamed: "renamed",
} as const;

function Line({ line }: { readonly line: ChangeLine }) {
  return (
    <div className="kit-change-line" data-kind={line.kind} role="row">
      <span className="kit-change-number" role="cell">
        {line.before}
      </span>
      <span className="kit-change-number" role="cell">
        {line.after}
      </span>
      <span className="kit-change-sign" role="cell" aria-hidden="true">
        {SIGN[line.kind]}
      </span>
      <span className="kit-change-text" role="cell">
        <span className="kit-spoken">{SPOKEN[line.kind]}</span>
        {line.text}
      </span>
    </div>
  );
}

function File({ file }: { readonly file: ChangeFile }) {
  const what = WHAT[file.change];
  const shown = file.hunks.some((hunk) => hunk.lines.length > 0);
  return (
    <li className="kit-change-file">
      <div className="kit-change-head">
        <Icon name="file" size="small" />
        <span className="kit-change-name">
          {file.change === "renamed" && file.from !== undefined
            ? `${file.from} → ${file.name}`
            : file.name}
        </span>
        {what !== undefined && <span className="kit-change-what">{what}</span>}
        <span className="kit-change-counts">
          <span data-kind="added">
            +{file.added}
            <span className="kit-spoken"> lines put in</span>
          </span>
          <span data-kind="removed">
            −{file.removed}
            <span className="kit-spoken"> lines taken away</span>
          </span>
        </span>
      </div>
      {shown ? (
        // Its lines can be scrolled with the keyboard, as any region that scrolls.
        <div
          className="kit-change-lines"
          role="table"
          aria-label={`The lines of ${file.name}`}
          tabIndex={0}
        >
          <div className="kit-change-table" role="rowgroup">
            {file.hunks.map((hunk) => (
              <Hunk key={hunk.header} hunk={hunk} />
            ))}
          </div>
        </div>
      ) : (
        <p className="kit-change-none">
          {file.binary
            ? "Not text: its lines are not shown."
            : "No line of it changed."}
        </p>
      )}
    </li>
  );
}

function Hunk({ hunk }: { readonly hunk: ChangeFile["hunks"][number] }) {
  return (
    <>
      <div className="kit-change-line" data-kind="hunk" role="row">
        <span className="kit-change-number" role="cell" />
        <span className="kit-change-number" role="cell" />
        <span className="kit-change-sign" role="cell" />
        <span className="kit-change-text" role="cell">
          {hunk.header}
        </span>
      </div>
      {hunk.lines.map((line) => (
        <Line
          key={`${line.kind} ${line.before ?? ""} ${line.after ?? ""}`}
          line={line}
        />
      ))}
    </>
  );
}

export const ChangeFiles = (props: {
  readonly label: string;
  readonly files: readonly ChangeFile[];
}) => (
  <ul className="kit-change" aria-label={props.label}>
    {props.files.map((file) => (
      <File key={file.name} file={file} />
    ))}
  </ul>
);
