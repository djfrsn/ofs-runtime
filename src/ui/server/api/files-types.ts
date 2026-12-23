/**
 * The answers of the file route (`files.ts`): the files a factory is defined by, and the text of
 * one of them. A name is always relative to the factory's folder, with `/` between its parts.
 */

/** What a file is to the factory, which is also why the loader read it. */
export type FactoryFileKind =
  | "factory"
  | "worker"
  | "scorer"
  | "automation"
  | "benchmark"
  | "stage"
  | "runner"
  | "webhook"
  | "skill";

export interface FactoryFileView {
  /** Its name in the factory's folder (`workers/reviewer/worker.md`); what `?name=` takes. */
  name: string;
  kind: FactoryFileKind;
  bytes: number;
}

/** `GET /api/factory/<id>/files`. */
export interface FactoryFilesResponse {
  /** The server's clock when it read the folder: the listing is read anew for every request. */
  now: string;
  factory: { id: string; name: string };
  /** The factory file first, then by kind in the order above, then by name. */
  files: FactoryFileView[];
  /** The most bytes of one file that `/file` sends. */
  maxBytes: number;
  /** Set when the folder cannot be read at all: why. `files` is then empty. */
  problem?: string;
}

/** `GET /api/factory/<id>/file?name=<name>`. */
export interface FactoryFileResponse {
  now: string;
  name: string;
  kind: FactoryFileKind;
  bytes: number;
  /** Lines of `text`; a last line without an end counts. */
  lines: number;
  /** The file as UTF-8 text, line ends as `\n`, a byte-order mark removed. Text, never markup. */
  text: string;
}
