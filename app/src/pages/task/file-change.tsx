/** A changed file of a task, or of a trial of a benchmark, in the list: its row, and what the row opens to. */
import { type ReactNode, useRef, useState } from "react";
import { type FileKind, FileRow, type Lines } from "../../kit/commits.tsx";
import { LoadingWord } from "../../kit/data-state.tsx";
import { FileLines, FileSaid } from "../../kit/file-change.tsx";
import { plural } from "./event-parts.ts";
import {
  type AskedFile,
  type FileAnswer,
  useFileChange,
} from "./file-change-reads.ts";

type Compared = Exclude<FileAnswer, { state: "gone" }>;
type Binary = Extract<FileAnswer, { state: "binary" }>;

const IMAGE = /\.(?:avif|bmp|gif|ico|jpe?g|png|webp)$/i;

const UNITS = ["B", "KB", "MB", "GB"] as const;

/** A size as a person reads it: `24 KB`. */
export function bytesText(bytes: number): string {
  let value = bytes;
  let at = 0;
  while (Math.round(value) >= 1024 && at < UNITS.length - 1) {
    value /= 1024;
    at += 1;
  }
  const digits = value < 10 && at > 0 ? 1 : 0;
  return `${Number(value.toFixed(digits))} ${UNITS[at]}`;
}

/** What a binary file is, and its two sizes, or the one there is. */
export function binaryWords(path: string, { bytes }: Binary): string {
  const what = IMAGE.test(path) ? "Image" : "Binary file";
  const { before, after } = bytes;
  if (before === null)
    return `${what} added${after === null ? "" : ` · ${bytesText(after)}`}`;
  if (after === null) return `${what} removed · ${bytesText(before)}`;
  return `${what} · ${bytesText(before)} → ${bytesText(after)}`;
}

/** What the server says of a file with no lines in this change. */
const NOT_THERE =
  "The task's change as a whole has nothing in this file. A later commit undid or renamed it, or it came with the target branch.";

function RestText(rest: NonNullable<ReturnType<typeof useFileChange>["rest"]>) {
  if (rest.failed) return "The lines after these could not be read. Try again.";
  const said = [
    ...(rest.lines > rest.next
      ? [`${rest.lines.toLocaleString("en-US")} lines left`]
      : []),
    ...(rest.places > 1 ? [`${rest.places} more places`] : []),
  ];
  return said.length === 0 ? undefined : said.join(" · ");
}

/** The lines of a file, or a word that it has none. */
function LinesOf(props: {
  readonly path: string;
  readonly file: Compared;
  readonly read: ReturnType<typeof useFileChange>;
  readonly onClose: () => void;
}) {
  const { path, file, read, onClose } = props;
  const { hunks, rest } = read;
  const renamed = file.from !== undefined && `Renamed from ${file.from}`;
  if (hunks.length === 0)
    return (
      <FileSaid>
        {renamed ? `${renamed} · ` : ""}
        {file.change === "added"
          ? "File added · it is empty"
          : "No line of it changed"}
      </FileSaid>
    );
  return (
    <>
      {renamed && <FileSaid>{renamed}</FileSaid>}
      <FileLines
        path={path}
        hunks={hunks}
        rest={
          rest && {
            text: `Load ${rest.next.toLocaleString("en-US")} more`,
            note: RestText(rest),
            loading: rest.loading,
            onLoad: rest.load,
          }
        }
        onClose={onClose}
      />
    </>
  );
}

/** What a removed file had is seldom read: it is shown when it is asked for. */
function RemovedFile(props: {
  readonly file: Compared;
  readonly children: ReactNode;
}) {
  const [shown, show] = useState(false);
  const { removed } = props.file;
  if (removed === 0) return <FileSaid>File removed · it was empty</FileSaid>;
  return (
    <>
      <FileSaid
        act={{
          text: shown ? "Hide them" : "Show them",
          onAct: () => show(!shown),
        }}
      >
        File removed · {plural(removed, "line")}
      </FileSaid>
      {shown && props.children}
    </>
  );
}

function Opened(props: {
  readonly path: string;
  readonly read: ReturnType<typeof useFileChange>;
  readonly none: string;
  readonly onClose: () => void;
}) {
  const { path, read } = props;
  const { first } = read;
  if (read.failed)
    return (
      <FileSaid act={{ text: "Try again", onAct: read.again }}>
        The control room's server did not answer with this change.
      </FileSaid>
    );
  if (first === undefined)
    return (
      <FileSaid>
        <LoadingWord label="Reading the change" />
      </FileSaid>
    );
  if (first === null) return <FileSaid>{props.none}</FileSaid>;
  if (first.state === "gone" || first.state === "too-large")
    return <FileSaid>{first.why}</FileSaid>;
  if (first.state === "binary")
    return <FileSaid>{binaryWords(path, first)}</FileSaid>;
  const lines = <LinesOf {...props} file={first} />;
  return first.change === "removed" ? (
    <RemovedFile file={first}>{lines}</RemovedFile>
  ) : (
    lines
  );
}

/** One file of the list. Any number of them can be open. */
export function ChangedFile(props: {
  readonly asked: AskedFile;
  readonly name: ReactNode;
  readonly kind?: FileKind | undefined;
  readonly lines?: Lines | undefined;
  /** What is said when the change has no such file; the words of a task without it. */
  readonly none?: string;
}) {
  const { asked, name, kind, lines } = props;
  const [open, setOpen] = useState(false);
  const turn = useRef<HTMLButtonElement>(null);
  const read = useFileChange(asked, open);
  return (
    <FileRow
      path={asked.path}
      name={name}
      kind={kind}
      lines={lines}
      binary={read.first?.state === "binary"}
      open={open}
      onTurn={() => setOpen(!open)}
      turn={turn}
    >
      <Opened
        path={asked.path}
        read={read}
        none={props.none ?? NOT_THERE}
        onClose={() => {
          setOpen(false);
          turn.current?.focus();
        }}
      />
    </FileRow>
  );
}
