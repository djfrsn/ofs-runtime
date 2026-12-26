/**
 * What a task changed in one file, as lines:
 * `GET /api/task/<id>/file-change?repository=<name>&path=<path>&from=<n>`.
 *
 * It is read from git between two commits the task's own log names, the ones the page's counts of
 * that file are of: the task's base, as a review and the forge take it (`ownChangeBase`), and the
 * commit the forge was read for; or, where no pull request was read, the task's newest commit.
 *
 * With `&visit=<n>` it is what that visit of a stage changed in the file, and
 * `GET /api/task/<id>/visit/<n>/files` lists the files the visit changed, with the lines of each:
 * between the commit the work was at when the visit began and the last one made in it.
 *
 * A read must not run what a repository brings. git is asked with no external diff program and no
 * text conversion, may fetch nothing, and gets nothing of the request: the repository and the path
 * are only compared, with the ones the log and git's own list of changed files name, and `from` only
 * counts lines of what git answered. Each command has a limit in time and in size.
 */
import { join } from "node:path";
import type { PreparedRepo } from "../../../exec/events.js";
import { ownChangeBase } from "../../../exec/task-base.js";
import { type DiffHunk, parseDiff } from "../../../improve/diff.js";
import { git } from "../../../registry/git.js";
import { mappedCheckout } from "../../../registry/remote.js";
import type { UiContext } from "../context.js";
import { HttpError, intParam, refuseOtherSites } from "../http.js";
import type { Route } from "../routes.js";
import { type Changes, changesOf, type Ends, endsOf } from "./change-ends.js";
import { commitsOf } from "./commits.js";
import type {
  FileGoneView,
  FileLineView,
  FilePlaceView,
  TaskFileChangeResponse,
  VisitFilesResponse,
  VisitFileView,
} from "./file-change-types.js";
import { setIf } from "./lenient-fields.js";

/** The most lines of one answer; the rest is asked for. */
export const MOST_LINES = 400;
/** The most characters of one line that are sent. */
export const MOST_TEXT = 2000;
/** The most files of a visit that are listed; all are counted. */
const MOST_FILES = 200;
/** How long one git command may take. What it may write is the limit of `git` (16 MB). */
const TIMEOUT_MS = 15_000;

const SHA = /^[0-9a-f]{40,64}$/;

const GONE =
  "The commits of this change are not on this machine any more, so its lines cannot be shown.";
const NO_BEGIN =
  "The task's log does not say which commit its work began from, so its lines cannot be shown.";
const UNREAD = "git could not read this change on this machine.";
const TOO_LARGE = "This change is too large to be shown here.";

/** Objects are read as they are, and one that is missing is not fetched: a fetch starts programs. */
const READ_ENV = {
  GIT_NO_LAZY_FETCH: "1",
  GIT_ALLOW_PROTOCOL: "none",
  GIT_NO_REPLACE_OBJECTS: "1",
  GIT_OPTIONAL_LOCKS: "0",
};

/** The answer that ends a read that found no change to show. */
class Unread extends Error {}
/** git wrote more, or took longer, than it may. */
class TooLarge extends Error {}

/** What a git command that only reads wrote; nothing when it failed. */
async function read(
  dir: string,
  args: readonly string[],
): Promise<string | undefined> {
  let result: Awaited<ReturnType<typeof git>>;
  try {
    result = await git(dir, args, TIMEOUT_MS, READ_ENV);
  } catch (error) {
    const code =
      error instanceof Error && "code" in error ? error.code : undefined;
    if (code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") throw new TooLarge();
    throw error;
  }
  // How `git` ends a command that ran out of its time.
  if (result.code === 124) throw new TooLarge();
  return result.code === 0 ? result.stdout : undefined;
}

/** `git diff-tree` between two commits, with an answer no setting of a checkout changes. */
async function diffTree(
  dir: string,
  { base, head }: Pair,
  format: readonly string[],
  paths: readonly string[] = [],
): Promise<string> {
  const text = await read(dir, [
    "-c",
    "core.quotePath=false",
    "-c",
    "diff.suppressBlankEmpty=false",
    "--literal-pathspecs",
    "diff-tree",
    "-r",
    "-M",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--diff-algorithm=myers",
    "--submodule=short",
    ...format,
    base,
    head,
    "--",
    ...paths,
  ]);
  if (text === undefined) throw new Unread(UNREAD);
  return text;
}

/** The two commits a change is between. */
interface Pair {
  base: string;
  head: string;
}

/** One file of the task's change, as git lists it. */
interface Listed {
  path: string;
  from?: string;
  change: "changed" | "added" | "removed" | "renamed";
  /** The content before and after, by its object; none where the file was not there. */
  blobs: { before?: string; after?: string };
  added: number;
  removed: number;
  binary: boolean;
}

const RAW = /^:\d+ \d+ (?<before>[0-9a-f]+) (?<after>[0-9a-f]+) (?<how>[A-Z])/;
const COUNTS = /^(?<added>\d+|-)\t(?<removed>\d+|-)\t(?<path>[^]*)$/;
const CHANGES = new Map<string, Listed["change"]>([
  ["A", "added"],
  ["D", "removed"],
  ["R", "renamed"],
  // One removed file that became several: git calls all but one of them copies.
  ["C", "renamed"],
]);

/** The record of what became of a file, with the names that follow it. */
function rawOf(raw: Record<string, string>, next: () => string): Listed {
  const change = CHANGES.get(raw["how"] ?? "") ?? "changed";
  const from = change === "renamed" ? next() : undefined;
  const path = next();
  const file: Listed = {
    path,
    change,
    blobs: {},
    added: 0,
    removed: 0,
    binary: false,
  };
  setIf(file, "from", from);
  for (const side of ["before", "after"] as const)
    if (!/^0+$/.test(raw[side] ?? "0")) setIf(file.blobs, side, raw[side]);
  return file;
}

/**
 * The files `git diff-tree --raw --numstat -z` lists, by their names after the change: first what
 * became of each, then its lines. A name follows each record, and two do for a renamed file.
 */
function listedIn(text: string): Map<string, Listed> {
  const files = new Map<string, Listed>();
  const fields = text.split("\0").values();
  const next = () => fields.next().value ?? "";
  for (let field = next(); field !== ""; field = next()) {
    const raw = RAW.exec(field)?.groups;
    if (raw !== undefined) {
      const file = rawOf(raw, next);
      files.set(file.path, file);
      continue;
    }
    const counts = COUNTS.exec(field)?.groups;
    if (counts === undefined) throw new Unread(UNREAD);
    let path = counts["path"] ?? "";
    if (path === "") {
      next();
      path = next();
    }
    const file = files.get(path);
    if (file === undefined) throw new Unread(UNREAD);
    file.binary = counts["added"] === "-";
    file.added = Number(counts["added"]) || 0;
    file.removed = Number(counts["removed"]) || 0;
  }
  return files;
}

/** The first of the folders whose repository holds every one of the commits. */
async function holding(
  folders: readonly string[],
  commits: readonly string[],
): Promise<string | undefined> {
  if (!commits.every((commit) => SHA.test(commit))) return undefined;
  for (const folder of folders) {
    const args = ["rev-list", "--no-walk", "--quiet", ...commits, "--"];
    if ((await read(folder, args)) !== undefined) return folder;
  }
  return undefined;
}

/** Where the task's commits may be: its own worktree, else the checkout that was cut from. */
function foldersOf(
  ctx: UiContext,
  workspace: string,
  repo: PreparedRepo,
): string[] {
  const folders = [join(workspace, repo.dir)];
  let checkouts: Record<string, string>;
  try {
    ({ checkouts } = ctx.home.config());
  } catch {
    // A config that cannot be read names no checkout; other pages say what is wrong with it.
    return folders;
  }
  const checkout = mappedCheckout(checkouts, repo);
  return checkout === undefined ? folders : [...folders, checkout];
}

/** One part of a file as the page is given it; a line over `MOST_TEXT` is cut. */
export function placeOf({ header, continues, lines }: DiffHunk): FilePlaceView {
  const place: FilePlaceView = {
    lines: lines.map((line) => {
      const view: FileLineView = { kind: line.kind, text: line.text };
      setIf(view, "before", line.before);
      setIf(view, "after", line.after);
      if (line.text.length > MOST_TEXT) {
        view.text = line.text.slice(0, MOST_TEXT);
        view.more = line.text.length - MOST_TEXT;
      }
      return view;
    }),
  };
  const name = /^@@ [^@]* @@ (.*\S)/.exec(header)?.[1];
  setIf(place, "in", name);
  setIf(place, "continues", continues);
  return place;
}

async function sizeOf(
  dir: string,
  blob: string | undefined,
): Promise<number | null> {
  if (blob === undefined) return null;
  const size = await read(dir, ["cat-file", "-s", blob]);
  if (size === undefined) throw new Unread(UNREAD);
  return Number(size);
}

/** One file of the change, from its line `skip` on. */
async function changeOf(
  dir: string,
  pair: Pair,
  repository: string,
  file: Listed,
  skip: number,
): Promise<TaskFileChangeResponse> {
  const { path, from, change, blobs, added, removed, binary } = file;
  const compared = {
    repository,
    path,
    ...(from !== undefined && { from }),
    change,
    ...pair,
    added,
    removed,
  };
  if (binary)
    return {
      state: "binary",
      ...compared,
      bytes: {
        before: await sizeOf(dir, blobs.before),
        after: await sizeOf(dir, blobs.after),
      },
    };
  const format = [
    "--patch",
    "--unified=3",
    "--inter-hunk-context=0",
    "--src-prefix=a/",
    "--dst-prefix=b/",
  ];
  // Both names of a renamed file, or git would take it for a new one.
  const names = from === undefined ? [path] : [from, path];
  let text: string;
  try {
    text = await diffTree(dir, pair, format, names);
  } catch (error) {
    if (!(error instanceof TooLarge)) throw error;
    return { state: "too-large", ...compared, why: TOO_LARGE };
  }
  // A folder that took the place of the file is in the text too, by the names of its own files.
  const { files, left } = parseDiff(text, MOST_LINES, { skip, only: path });
  const own = files.filter(({ name }) => name === path);
  if (own.length === 0) throw new Unread(UNREAD);
  const lines: TaskFileChangeResponse = {
    state: "lines",
    ...compared,
    // A file that became a link, or was one, comes twice: removed, then added.
    places: own.flatMap(({ hunks }) => hunks.map(placeOf)),
  };
  if (left.lines > 0)
    lines.rest = {
      lines: left.lines,
      places: left.hunks,
      from: skip + MOST_LINES,
    };
  return lines;
}

/** The folder that holds the commits of a change, and the two it is between. */
async function comparedIn(
  ctx: UiContext,
  { workspace, synced }: Changes,
  repo: PreparedRepo,
  { from, first, head }: Ends,
): Promise<{ dir: string; pair: Pair }> {
  const begin = from ?? first;
  if (begin === undefined) throw new Unread(GONE);
  const commits = [begin, head];
  if (synced !== undefined) commits.push(synced);
  const dir = await holding(foldersOf(ctx, workspace, repo), commits);
  if (dir === undefined) throw new Unread(GONE);
  const parent =
    from ?? (await read(dir, ["rev-parse", "--verify", `${begin}^1`]))?.trim();
  if (parent === undefined) throw new Unread(GONE);
  const base = await ownChangeBase(dir, parent, synced, head, READ_ENV);
  return { dir, pair: { base, head } };
}

const LISTED = ["--raw", "--numstat", "-z", "--no-abbrev"];

/** The answer for a change that could not be read; any other error is one. */
function unread(error: unknown): FileGoneView {
  if (error instanceof Unread) return { state: "gone", why: error.message };
  if (error instanceof TooLarge) return { state: "gone", why: TOO_LARGE };
  throw error;
}

/**
 * Whether a commit of the task lists the file, though the log has no record of the workspace: that
 * of a task from before `workspace.prepared` was written.
 */
const beginsNowhere = (
  { visit, repos, events }: Changes,
  asked: { repository: string | null; path: string | null },
): boolean =>
  visit === undefined &&
  repos.length === 0 &&
  commitsOf(events).some(
    ({ repository, paths }) =>
      repository === asked.repository && paths.includes(asked.path ?? ""),
  );

async function fileChange(
  ctx: UiContext,
  taskId: string,
  asked: {
    repository: string | null;
    path: string | null;
    from: number;
    visit: string | null;
  },
): Promise<TaskFileChangeResponse> {
  const changes = changesOf(ctx, taskId, asked.visit);
  if (beginsNowhere(changes, asked)) return { state: "gone", why: NO_BEGIN };
  const missing = new HttpError(404, "the task changed no such file");
  // The names are only compared: what reaches git is the log's own and git's own.
  const repo = changes.repos.find(
    ({ repository }) => repository === asked.repository,
  );
  if (repo === undefined) throw missing;
  const ends = endsOf(ctx, changes)(repo);
  if (ends === undefined) throw missing;
  try {
    const { dir, pair } = await comparedIn(ctx, changes, repo, ends);
    const listed = listedIn(await diffTree(dir, pair, LISTED));
    const file = listed.get(asked.path ?? "");
    if (file === undefined) throw missing;
    return await changeOf(dir, pair, repo.repository, file, asked.from);
  } catch (error) {
    return unread(error);
  }
}

/** The files a visit changed, in the order of its repositories and of their names. */
async function visitFiles(
  ctx: UiContext,
  taskId: string,
  n: string,
): Promise<VisitFilesResponse> {
  const changes = changesOf(ctx, taskId, n);
  const visitEnds = endsOf(ctx, changes);
  const files: VisitFileView[] = [];
  const all = { count: 0, added: 0, removed: 0 };
  try {
    for (const repo of changes.repos) {
      const ends = visitEnds(repo);
      if (ends === undefined) continue;
      const { dir, pair } = await comparedIn(ctx, changes, repo, ends);
      const listed = listedIn(await diffTree(dir, pair, LISTED));
      for (const { path, change, added, removed, binary } of listed.values()) {
        all.count += 1;
        all.added += added;
        all.removed += removed;
        if (files.length === MOST_FILES) continue;
        const file = { repository: repo.repository, path, change };
        files.push({ ...file, added, removed, ...(binary && { binary }) });
      }
    }
  } catch (error) {
    return unread(error);
  }
  return { state: "files", ...all, files };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/file-change$/,
    handle: ({ ctx, params, url, res }) => {
      // It starts git, so no page of another site may have a browser ask for it.
      refuseOtherSites(res.req);
      return fileChange(ctx, params["task"] ?? "", {
        repository: url.searchParams.get("repository"),
        path: url.searchParams.get("path"),
        from: intParam(url, "from", 0),
        visit: url.searchParams.get("visit"),
      });
    },
  },
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/visit\/(?<n>[^/]+)\/files$/,
    handle: ({ ctx, params, res }) => {
      refuseOtherSites(res.req);
      return visitFiles(ctx, params["task"] ?? "", params["n"] ?? "");
    },
  },
];
