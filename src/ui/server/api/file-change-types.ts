/**
 * The answer of `GET /api/task/<id>/file-change` (`file-change.ts`): what a task changed in one
 * file, as lines. Types only, so the control room's page can name them without the server's code.
 */

/** A line of a change, with its number in the file before and after it. Text, never markup. */
export interface FileLineView {
  /** `same` for a line around the change. */
  kind: "same" | "removed" | "added";
  /** Absent for a line that was added. */
  before?: number;
  /** Absent for a line that was removed. */
  after?: number;
  text: string;
  /** How many more characters the line has than are sent; absent when it is whole. */
  more?: number;
}

/** One part of the file that changed, with the lines around it. */
export interface FilePlaceView {
  /** The function it is in, or what git takes for one; absent where git names none. */
  in?: string;
  /** Its first lines were in the part before this one. */
  continues?: true;
  lines: FileLineView[];
}

/** The file, and the two commits it is compared between. */
interface FileCompared {
  repository: string;
  path: string;
  /** Its name before, when the change renamed it. */
  from?: string;
  change: "changed" | "added" | "removed" | "renamed";
  base: string;
  head: string;
  /** Lines of the whole change, also when only a part of it is sent; none for a binary file. */
  added: number;
  removed: number;
}

/** The change as lines, or a part of it. */
interface FileLinesView extends FileCompared {
  state: "lines";
  /** Empty when no line changed: a file that was only renamed, or is empty. */
  places: FilePlaceView[];
  /** What comes after this part, and what to ask for it with (`from`); absent at the end. */
  rest?: { lines: number; places: number; from: number };
}

/** A binary file: its size in bytes before and after; null where it was not there. */
interface FileBinaryView extends FileCompared {
  state: "binary";
  bytes: { before: number | null; after: number | null };
}

/** A change over the limits of one read: how much it is, and no lines. */
interface FileTooLargeView extends FileCompared {
  state: "too-large";
  why: string;
}

/** The change cannot be read on this machine; `why` is a sentence for a person. */
export interface FileGoneView {
  state: "gone";
  why: string;
}

export type TaskFileChangeResponse =
  | FileLinesView
  | FileBinaryView
  | FileTooLargeView
  | FileGoneView;

/** A file a visit of a stage changed. */
export interface VisitFileView {
  repository: string;
  path: string;
  change: FileCompared["change"];
  /** Lines; none for a binary file. */
  added: number;
  removed: number;
  binary?: true;
}

/** The answer of `GET /api/task/<id>/visit/<n>/files`: what the visit changed, file by file. */
export type VisitFilesResponse =
  | {
      state: "files";
      /** All of them, and their lines; `files` holds the first 200. */
      count: number;
      added: number;
      removed: number;
      files: VisitFileView[];
    }
  | FileGoneView;

/** Without the two commits: a trial's change is a patch, whose end is no commit. */
type Unpinned<Of> = Of extends { base: string }
  ? Omit<Of, "base" | "head">
  : Of;

/** The answer of `GET /api/bench-trial/file-change` (`bench-trial.ts`). */
export type TrialFileChangeResponse = Unpinned<TaskFileChangeResponse>;
