/**
 * The files a factory is defined by: a tree of them beside the text of the one that is chosen, the
 * chips over it, and what the files get wrong under it. The text is drawn as text, a line at a
 * time with its number: nothing of it is ever markup.
 */
import { type ReactNode, useMemo, useState } from "react";
import { type CodeKind, type CodePiece, codeLines } from "./code-tokens.ts";
import { Icon, type IconName } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./file-view.css";

const NOT_BUILT = "Not built yet";

/** The line of chips over the files. */
export const FileFacts = (props: { readonly children: ReactNode }) => (
  <div className="kit-file-facts">{props.children}</div>
);

/** Where the files are from, as an identifier; with a `tone`, what is so of them, in words. */
export const FileChip = (props: {
  readonly icon: IconName;
  readonly text: string;
  readonly tone?: "ok" | "warn" | "fail";
  /** What the identifier is, for who does not see its icon. */
  readonly about?: string;
}) => (
  <span className="kit-file-chip" data-tone={props.tone}>
    <Icon name={props.icon} size="small" />
    {props.about !== undefined && (
      <span className="kit-spoken">{props.about}: </span>
    )}
    <span className="kit-file-chip-text" title={props.text}>
      {props.text}
    </span>
  </span>
);

/** At the end of the chips: what is not built, off, and after it when the files were read. */
export const FileFresh = (props: {
  /** What the design says here that the control room cannot do yet. */
  readonly off: string;
  readonly text: string;
}) => (
  <span className="kit-file-fresh">
    <span className="kit-file-fresh-dot" aria-hidden="true" />
    <Tooltip text={NOT_BUILT}>
      <span className="kit-file-off" aria-disabled="true" tabIndex={0}>
        {props.off}
      </span>
    </Tooltip>
    <span aria-hidden="true">·</span>
    <span>{props.text}</span>
  </span>
);

/** The tree and the pane of one file, in one box. */
export const Files = (props: { readonly children: ReactNode }) => (
  <div className="kit-files">{props.children}</div>
);

interface Folder {
  readonly name: string;
  readonly path: string;
  readonly folders: Folder[];
  readonly files: { readonly name: string; readonly path: string }[];
  count: number;
}

/** The names as folders in folders, in the order they are given. */
function treeOf(names: readonly string[]): Folder {
  const root: Folder = { name: "", path: "", folders: [], files: [], count: 0 };
  for (const path of names) {
    const parts = path.split("/");
    const file = parts.pop() ?? path;
    let at = root;
    for (const part of parts) {
      at.count += 1;
      let next = at.folders.find((folder) => folder.name === part);
      if (next === undefined) {
        const within = at.path === "" ? part : `${at.path}/${part}`;
        next = { name: part, path: within, folders: [], files: [], count: 0 };
        at.folders.push(next);
      }
      at = next;
    }
    at.count += 1;
    at.files.push({ name: file, path });
  }
  return root;
}

function FolderRows(props: {
  readonly folder: Folder;
  readonly depth: number;
  readonly current: string | undefined;
  readonly closed: ReadonlySet<string>;
  readonly onToggle: (path: string) => void;
  readonly onPick: (path: string) => void;
}) {
  const { folder, depth, current, closed, onToggle, onPick } = props;
  return (
    <>
      {folder.files.map((file) => (
        <li key={file.path}>
          <button
            type="button"
            className="kit-file-row"
            data-kind="file"
            data-depth={depth}
            aria-current={file.path === current ? "true" : undefined}
            title={file.path}
            onClick={() => onPick(file.path)}
          >
            <Icon name="document" size="small" />
            <span className="kit-file-row-name">{file.name}</span>
          </button>
        </li>
      ))}
      {folder.folders.map((inner) => {
        const open = !closed.has(inner.path);
        return (
          <li key={inner.path}>
            <button
              type="button"
              className="kit-file-row"
              data-kind="folder"
              data-depth={depth}
              aria-expanded={open}
              onClick={() => onToggle(inner.path)}
            >
              <Icon name={open ? "open" : "chevron"} size="micro" />
              <Icon name="folder" size="small" />
              <span className="kit-file-row-name">{inner.name}</span>
              {!open && (
                <span className="kit-file-row-count">
                  {inner.count === 1 ? "1 file" : `${inner.count} files`}
                </span>
              )}
            </button>
            {open && (
              <ul>
                <FolderRows {...props} folder={inner} depth={depth + 1} />
              </ul>
            )}
          </li>
        );
      })}
    </>
  );
}

/**
 * The files by their names (`workers/reviewer/worker.md`), as folders that open and close. A folder
 * is open until it is closed, but for those named in `closed` at first.
 */
export function FileTree(props: {
  /** What the files are of: the tree's accessible name. */
  readonly label: string;
  readonly names: readonly string[];
  readonly current: string | undefined;
  readonly onPick: (name: string) => void;
  /** The folders that are closed at first, by their path. */
  readonly closed?: readonly string[];
}) {
  const { label, names, current, onPick } = props;
  const [closed, setClosed] = useState(() => new Set(props.closed ?? []));
  const tree = useMemo(() => treeOf(names), [names]);
  const toggle = (path: string) => {
    const next = new Set(closed);
    if (!next.delete(path)) next.add(path);
    setClosed(next);
  };
  return (
    <nav className="kit-file-tree" aria-label={label}>
      <ul>
        <FolderRows
          folder={tree}
          depth={0}
          current={current}
          closed={closed}
          onToggle={toggle}
          onPick={onPick}
        />
      </ul>
    </nav>
  );
}

/** Beside the tree: the head of the chosen file over its text, or over what is said in its place. */
export const FilePane = (props: { readonly children: ReactNode }) => (
  <div className="kit-file-pane">{props.children}</div>
);

/** One file in a box of its own, where there is no tree: its head over its text. */
export const FileBox = (props: { readonly children: ReactNode }) => (
  <div className="kit-files" data-alone="true">
    <div className="kit-file-pane">{props.children}</div>
  </div>
);

/** A button of the design for what is not built, at its place in a file's head or a finding. */
const FileActionOff = (props: {
  readonly text: string;
  readonly about: string;
}) => (
  <Tooltip text={NOT_BUILT}>
    <button type="button" className="kit-file-action" aria-disabled="true">
      {props.text}
      <span className="kit-spoken">: {props.about}</span>
    </button>
  </Tooltip>
);

/** A quiet button in a file's head, with what it last did said to who does not see it. */
export const FileAction = (props: {
  readonly text: string;
  readonly onClick: () => void;
  /** What came of the last click, read aloud: "Copied". */
  readonly said: string;
}) => (
  <button type="button" className="kit-file-action" onClick={props.onClick}>
    {props.text}
    <span role="status" className="kit-spoken">
      {props.said}
    </span>
  </button>
);

/** The name of a file, how long it is, that it is only read, and what can be done with it. */
export const FileHead = (props: {
  readonly name: string;
  /** Absent while it is not known. */
  readonly lines?: number | undefined;
  /** At the end of the line, after the badge. */
  readonly action?: ReactNode;
}) => (
  <div className="kit-file-head">
    <Icon name="document" />
    <h2 className="kit-file-head-name" title={props.name}>
      {props.name}
    </h2>
    {props.lines !== undefined && (
      <span className="kit-file-head-lines">
        {props.lines === 1 ? "1 line" : `${props.lines} lines`}
      </span>
    )}
    <span className="kit-file-head-end">
      <span className="kit-file-badge">
        <Icon name="lock" size="micro" />
        Read-only
      </span>
      {props.action}
    </span>
  </div>
);

/** Each line with its number, and each of its pieces with the place in the line it begins at. */
function numbered(lines: readonly (readonly CodePiece[])[]) {
  return lines.map((pieces, at) => {
    let from = 0;
    return {
      number: at + 1,
      pieces: pieces.map((piece) => {
        const placed = { ...piece, from };
        from += piece.text.length;
        return placed;
      }),
    };
  });
}

/**
 * The text of a file, each line with its number. `marked` lines stand on a fill: the lines
 * something is said about.
 */
export function CodeView(props: {
  /** The file's name: the accessible name of the text. */
  readonly label: string;
  readonly text: string;
  readonly kind: CodeKind;
  readonly marked?: readonly number[];
  /** Puts what is longer than the view on lines of its own, for a file that is read and not copied. */
  readonly wrap?: boolean;
}) {
  const { label, text, kind, marked = [], wrap = false } = props;
  const lines = useMemo(() => numbered(codeLines(text, kind)), [text, kind]);
  return (
    // A region that scrolls sideways is reached by the keyboard, to be scrolled with it.
    <section
      className="kit-code"
      aria-label={label}
      tabIndex={0}
      data-wrap={wrap || undefined}
    >
      {lines.map((line) => (
        <div
          key={line.number}
          className="kit-code-line"
          data-marked={marked.includes(line.number) || undefined}
        >
          <span className="kit-code-number" aria-hidden="true">
            {line.number}
          </span>
          <span>
            {line.pieces.map((piece) => (
              <span key={piece.from} data-token={piece.token}>
                {piece.text}
              </span>
            ))}
          </span>
        </div>
      ))}
    </section>
  );
}

/** In the pane in place of a file's text: that it loads, or why it cannot be shown. */
export const FileSaid = (props: { readonly children: ReactNode }) => (
  <div className="kit-file-said">{props.children}</div>
);

/** One quiet line under the files, after an info icon. */
export const FileNote = (props: { readonly text: string }) => (
  <p className="kit-file-note">
    <Icon name="info" size="small" />
    {props.text}
  </p>
);

export interface FileFinding {
  readonly id: string;
  readonly grave: boolean;
  /** The file, and the place in it. */
  readonly where: string;
  readonly message: string;
  readonly code: string;
}

/** What the files get wrong: each with where it is, and the way there, which is not built. */
export const FileFindings = (props: {
  readonly findings: readonly FileFinding[];
}) => (
  <ul className="kit-file-findings" aria-label="Findings">
    {props.findings.map((finding) => (
      <li
        key={finding.id}
        className="kit-file-finding"
        data-grave={finding.grave}
      >
        <Icon name="warning" />
        <span className="kit-spoken">
          {finding.grave ? "Error" : "Warning"}:{" "}
        </span>
        {finding.where !== "" && (
          <span className="kit-file-finding-where">{finding.where}</span>
        )}
        <span className="kit-file-finding-text">
          {finding.message}{" "}
          <code className="kit-file-finding-code">{finding.code}</code>
        </span>
        <FileActionOff text="Go to line" about={finding.where} />
      </li>
    ))}
  </ul>
);

/** What was found in the files, a line each after a check. */
export const FileChecks = (props: { readonly checks: readonly string[] }) => (
  <ul className="kit-file-checks" aria-label="Found">
    {props.checks.map((check) => (
      <li key={check} className="kit-file-check">
        <Icon name="check" size="small" />
        {check}
      </li>
    ))}
  </ul>
);
