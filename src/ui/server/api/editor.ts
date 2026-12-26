/**
 * Opening a file a task names in the person's code editor.
 *
 * - `GET /api/task/<id>/editor`: the files the task's records name (the findings of its reviews, the
 *   places they name for the criteria, and the files it changed), each with why it cannot be opened,
 *   where it cannot, and then its address on the forge when the change is there.
 * - `GET /api/task/<id>/editor/open?file=<name>&line=<n>`: this server hands the file to VS Code,
 *   by the address the editor registers with the system (`vscode://file/<path>:<line>`), and
 *   answers with nothing (204).
 *
 * The server opens the file and does not tell the page where it is: no answer names a folder of
 * this machine (docs/ui.md, "Security model"), and the editor's address holds one. So it works only
 * where the server is reached at its machine's own loopback address. A request chooses among the
 * names the task's records hold; it never gives a path.
 */
import { createHash } from "node:crypto";
import { existsSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, resolve, sep } from "node:path";
import type { EventOf } from "../../../exec/events.js";
import { factoryPaths, taskWorkspacePath } from "../../../exec/home.js";
import { fieldsOf } from "../../../numbers/payload.js";
import type { UiContext } from "../context.js";
import { HttpError, intParam, refuseOtherSites, sendNothing } from "../http.js";
import { lastReading } from "../pull-reads.js";
import type { Route } from "../routes.js";
import { criterionAnswers, reviewFindings, reviewVerdict } from "./course.js";
import type { EditorFileView, TaskEditorResponse } from "./editor-types.js";
import { inside } from "./improve.js";
import { findTask } from "./task.js";

const REMOTE =
  "This control room runs on another machine. A file opens only in an editor on that machine.";
const OFF =
  "This control room was started with OFS_NO_OPEN=1, so it opens nothing.";
const REMOVED = "The task's workspace was removed.";
const OUTSIDE = "This name leads outside the task's workspace.";
const MISSING = "The task's workspace has no such file now.";
const SEVERAL = "More than one repository of the task has a file of this name.";

/** What the task's log says of its files. */
interface Records {
  /** Each file a record names, with the worktrees the record puts it in; none where it says none. */
  files: Map<string, Set<string>>;
  /** The folders of the task's worktrees, from its workspace. */
  worktrees: string[];
  /** The changed files that are on the forge. */
  pushed: Set<string>;
  /** The changed files that were committed after the last push. */
  waiting: string[];
  /** The address of the task's last pull request. */
  pull?: string;
}

const EVENT_TYPES = [
  "workspace.prepared",
  "workspace.committed",
  "output.accepted",
  "deliver.pushed",
  "deliver.pull_request",
] as const;

function note({ files }: Records, file: string, worktree?: string): void {
  const worktrees = files.get(file) ?? new Set<string>();
  if (worktree !== undefined) worktrees.add(worktree);
  files.set(file, worktrees);
}

function foldRecord(
  records: Records,
  event: EventOf<(typeof EVENT_TYPES)[number]>,
): void {
  if (event.type === "workspace.prepared")
    records.worktrees = event.payload.repos.map(({ dir }) => dir);
  else if (event.type === "workspace.committed")
    for (const path of event.payload.paths) {
      note(records, path, event.payload.dir);
      records.waiting.push(path);
    }
  else if (event.type === "output.accepted") {
    const outputs = fieldsOf(event.payload.outputs);
    if (reviewVerdict(outputs) === undefined) return;
    for (const { file } of reviewFindings(outputs))
      if (file !== "") note(records, file);
    for (const { places = [] } of criterionAnswers(outputs))
      for (const { file } of places) note(records, file);
  } else if (event.type === "deliver.pushed")
    for (const path of records.waiting.splice(0)) records.pushed.add(path);
  else records.pull = event.payload.url;
}

/** The records of a task, and the folder its files are in. */
function recordsOf(ctx: UiContext, taskId: string) {
  const { entry, store, task } = findTask(ctx, taskId);
  const records: Records = {
    files: new Map(),
    worktrees: [],
    pushed: new Set(),
    waiting: [],
  };
  for (const event of store.eventsOf(task.id, EVENT_TYPES))
    foldRecord(records, event);
  // The page lists the files of the pull request as the forge has them, once they were read.
  const { pull } = records;
  const reading = pull === undefined ? undefined : lastReading(ctx, pull);
  for (const { path } of reading?.changes?.list ?? []) {
    note(records, path);
    records.pushed.add(path);
  }
  const paths = factoryPaths(
    { name: entry.name, root: entry.path },
    ctx.home.env,
  );
  return { records, workspace: taskWorkspacePath(paths, task.id) };
}

/** The real path of a regular file, links followed; nothing where there is none. */
function realFile(path: string): string | undefined {
  try {
    const real = realpathSync(path);
    return statSync(real).isFile() ? real : undefined;
  } catch {
    return undefined;
  }
}

type Place = { path: string } | { why: string };

/** Where a file of the records is. It must lie inside the workspace, also once links are followed. */
function placeOf(
  { files, worktrees }: Records,
  workspace: string,
  file: string,
): Place {
  // A task whose factory drives no repository works in the workspace itself.
  const all = worktrees.length > 0 ? worktrees : ["."];
  // `ofs clean` removes the worktrees and leaves the folder they were in.
  if (!all.some((dir) => existsSync(resolve(workspace, dir))))
    return { why: REMOVED };
  const root = realpathSync(workspace);
  const named = [...(files.get(file) ?? [])];
  const paths = (named.length > 0 ? named : all).map((dir) =>
    resolve(root, dir, file),
  );
  if (
    isAbsolute(file) ||
    paths.some((path) => inside(root, path) === undefined)
  )
    return { why: OUTSIDE };
  const found = paths.flatMap((path) => {
    const real = realFile(path);
    return real === undefined ? [] : [{ path, real }];
  });
  const [first] = found;
  if (first === undefined) return { why: MISSING };
  if (found.length > 1) return { why: SEVERAL };
  return inside(root, first.real) === undefined
    ? { why: OUTSIDE }
    : { path: first.path };
}

/** This machine's own names in a `Host`, which was held to the server's own before any route. */
const LOCAL_HOST = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;

/** Why this server opens no file for this request, whichever it is; nothing where it does. */
function closedBecause(ctx: UiContext, host = ""): string | undefined {
  if (!LOCAL_HOST.test(host)) return REMOTE;
  return ctx.home.env["OFS_NO_OPEN"] === "1" ? OFF : undefined;
}

/** The file among the changes of a pull request, by the anchor the forge gives each file. */
const onForge = (pull: string, file: string) =>
  `${pull.replace(/\/$/, "")}/files#diff-${createHash("sha256").update(file).digest("hex")}`;

function fileView(
  { pull, pushed }: Records,
  file: string,
  place: Place,
): EditorFileView {
  if ("path" in place) return { file };
  return pull !== undefined && pushed.has(file)
    ? { file, why: place.why, forge: onForge(pull, file) }
    : { file, why: place.why };
}

/** The address VS Code opens a file by. Each name is encoded, so none can say more than a name. */
function editorAddress(path: string, line: number): string {
  const names = path.split(sep).map(encodeURIComponent).join("/");
  const from = names.startsWith("/") ? names : `/${names}`;
  return `vscode://file${from}${line > 0 ? `:${line}` : ""}`;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/editor$/,
    handle: ({ ctx, params, res }): TaskEditorResponse => {
      const { records, workspace } = recordsOf(ctx, params["task"] ?? "");
      const closed = closedBecause(ctx, res.req.headers.host);
      const place = (file: string) =>
        closed === undefined
          ? placeOf(records, workspace, file)
          : { why: closed };
      return {
        files: [...records.files.keys()].map((file) =>
          fileView(records, file, place(file)),
        ),
      };
    },
  },
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/editor\/open$/,
    handle: async ({ ctx, params, url, res }) => {
      // It starts a program, so no page of another site may have a browser ask for it.
      refuseOtherSites(res.req);
      const { records, workspace } = recordsOf(ctx, params["task"] ?? "");
      const closed = closedBecause(ctx, res.req.headers.host);
      if (closed !== undefined) throw new HttpError(403, closed);
      const file = url.searchParams.get("file") ?? "";
      const line = intParam(url, "line", 0);
      if (!records.files.has(file))
        throw new HttpError(403, "No record of this task names that file.");
      const place = placeOf(records, workspace, file);
      if ("why" in place)
        throw new HttpError(place.why === OUTSIDE ? 403 : 409, place.why);
      if (!(await ctx.openAddress(editorAddress(place.path, line))))
        throw new HttpError(
          502,
          "This machine could not open VS Code. Is it installed?",
        );
      sendNothing(res);
      return undefined;
    },
  },
];
