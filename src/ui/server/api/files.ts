/**
 * The factory's own files, for the Factory definition page and a worker's file:
 *
 *   GET /api/factory/<id>/files              the files the factory is defined by
 *   GET /api/factory/<id>/file?name=<name>   the text of one of them
 *
 * A request never composes a path. The listing is what the loader itself reads to build the
 * factory (`readFactoryTree`: the factory file, every worker, scorer, automation, runner, webhook,
 * benchmark suite and task, and the skill files) plus the prompt files and the review rules its
 * blueprint names, each under the relative name the runtime knows it by. `?name=` is looked up in that listing by exact
 * match, and only a name found there reaches the disk, as the listing wrote it. So `..`, an
 * absolute path, a file of the folder that defines nothing, and any other name are the same 404.
 *
 * Nothing follows a symlink: a file that is one, or that sits below one, is not listed
 * (`walkPath`), and the file is opened without following one. A file over `MAX_BYTES` is a 413 and
 * one that is not UTF-8 text a 415. No answer names a folder of this machine. The root is the
 * map's (`mapRoot`): the working tree, or the copy of the commit a source branch names.
 */
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { walkRawStages } from "../../../load/blueprint-walk.js";
import { normaliseNewlines, walkPath } from "../../../load/fs.js";
import { isObject, isString } from "../../../load/json.js";
import { type FactoryTree, readFactoryTree } from "../../../load/loader.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { insideRoot } from "../../../resolve/prompt-file.js";
import { reviewRulesPath } from "../../../review/rules.js";
import type { UiContext } from "../context.js";
import { mapRoot } from "../factory-map.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import type {
  FactoryFileKind,
  FactoryFileResponse,
  FactoryFilesResponse,
  FactoryFileView,
} from "./files-types.js";

/** The most bytes of one file that is sent: a definition file is a page or two of text. */
export const MAX_BYTES = 256 * 1024;

const KINDS: readonly FactoryFileKind[] = [
  "factory",
  "worker",
  "scorer",
  "automation",
  "benchmark",
  "stage",
  "runner",
  "webhook",
  "skill",
];

export function entry(ctx: UiContext, id: string): RegisteredFactory {
  const found = ctx.home.registered().find((e) => e.id === id);
  if (!found) throw new HttpError(404, "no such factory");
  return found;
}

/** The prompt and rules files the factory's own blueprint names, as the resolver would read them. */
function stageFiles(tree: FactoryTree): string[] {
  const names: string[] = [];
  walkRawStages(tree.factory?.data["blueprint"], "/blueprint", ({ stage }) => {
    const prompt = stage["prompt"];
    const file = isObject(prompt) ? prompt["file"] : undefined;
    for (const path of [file, reviewRulesPath(stage)]) {
      const name = isString(path) ? insideRoot(path) : undefined;
      if (name !== undefined) names.push(name);
    }
  });
  return names;
}

/** Every name the loader reads in this tree, each with what it is. A name is listed once. */
function namesOf(tree: FactoryTree): Map<string, FactoryFileKind> {
  const names = new Map<string, FactoryFileKind>();
  const add = (name: string, kind: FactoryFileKind) => {
    if (!names.has(name)) names.set(name, kind);
  };
  add("factory.yaml", "factory");
  // What is present, and not only what parsed: a file with an error in it is the one to show.
  for (const name of tree.present.workers)
    add(`workers/${name}/worker.md`, "worker");
  for (const name of tree.present.scorers)
    add(`scorers/${name}/scorer.md`, "scorer");
  for (const name of tree.present.automations)
    add(`automations/${name}/automation.md`, "automation");
  for (const [suite, tasks] of tree.present.tasks) {
    add(`benchmarks/${suite}/suite.yaml`, "benchmark");
    for (const task of tasks)
      add(`benchmarks/${suite}/tasks/${task}.yaml`, "benchmark");
  }
  for (const name of stageFiles(tree)) add(name, "stage");
  for (const name of tree.present.runners)
    add(`runners/${name}.yaml`, "runner");
  for (const name of tree.present.webhooks)
    add(`webhooks/${name}.yaml`, "webhook");
  for (const name of tree.skillFiles) add(name, "skill");
  return names;
}

const placeOf = (root: string, name: string) => join(root, ...name.split("/"));

/** Opens a listed file without following a symlink at its end; `undefined` when it is not there. */
function opened(root: string, name: string): number | undefined {
  // No part of the name is a symlink, and its end is a regular file (lstat, never followed).
  if (walkPath(root, name).kind !== "file") return undefined;
  try {
    // `O_NOFOLLOW` where the system has it: the file may have been replaced since the walk.
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
    return openSync(placeOf(root, name), flags);
  } catch {
    return undefined;
  }
}

/** The size of a listed file, or `undefined` for one that is no regular file to read. */
function sizeOf(root: string, name: string): number | undefined {
  const fd = opened(root, name);
  if (fd === undefined) return undefined;
  try {
    const stat = fstatSync(fd);
    return stat.isFile() ? stat.size : undefined;
  } catch {
    return undefined;
  } finally {
    closeSync(fd);
  }
}

/** The listing of the folder at `root`: the names the loader reads that are regular files. */
function listing(root: string): FactoryFileView[] {
  const files: FactoryFileView[] = [];
  for (const [name, kind] of namesOf(readFactoryTree(root).tree)) {
    const bytes = sizeOf(root, name);
    if (bytes !== undefined) files.push({ name, kind, bytes });
  }
  return files.toSorted(
    (a, b) =>
      KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
}

async function factoryFiles(
  ctx: UiContext,
  id: string,
): Promise<FactoryFilesResponse> {
  const found = entry(ctx, id);
  const response: FactoryFilesResponse = {
    now: ctx.nowIso(),
    factory: { id: found.id, name: found.name },
    files: [],
    maxBytes: MAX_BYTES,
  };
  const source = await mapRoot(found, ctx.home.env);
  if ("problem" in source) response.problem = source.problem.message;
  else response.files = listing(source.root);
  return response;
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

/** The bytes of an open file, at most `most` of them; a longer one is refused. */
function bytesOf(fd: number, most: number): Buffer {
  const stat = fstatSync(fd);
  if (!stat.isFile()) throw new HttpError(404, "no such file");
  const tooLarge = new HttpError(
    413,
    `the file is too large to show: over ${most} bytes`,
  );
  if (stat.size > most) throw tooLarge;
  // One byte more than is allowed: a file that grew since it was measured is still refused.
  const buffer = Buffer.alloc(most + 1);
  let length = 0;
  for (;;) {
    const read = readSync(fd, buffer, length, buffer.length - length, null);
    if (read === 0) break;
    length += read;
    if (length > most) throw tooLarge;
  }
  return buffer.subarray(0, length);
}

/**
 * The bytes of a file by a name the runtime found in the factory's folder, and no request composed:
 * no symlink is followed, and a file over `most` bytes is refused.
 */
export function readListed(root: string, name: string, most: number): Buffer {
  const fd = opened(root, name);
  if (fd === undefined) throw new HttpError(404, "no such file");
  try {
    return bytesOf(fd, most);
  } finally {
    closeSync(fd);
  }
}

function textOf(bytes: Buffer): string {
  const notText = new HttpError(415, "the file is not text");
  // A NUL byte is valid UTF-8 and is in no file of text.
  if (bytes.includes(0)) throw notText;
  try {
    const text = utf8.decode(bytes);
    return normaliseNewlines(text.startsWith("\uFEFF") ? text.slice(1) : text);
  } catch {
    throw notText;
  }
}

const linesOf = (text: string) =>
  text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

async function factoryFile(
  ctx: UiContext,
  id: string,
  asked: string | null,
): Promise<FactoryFileResponse> {
  const found = entry(ctx, id);
  const missing = new HttpError(404, "no such file");
  const source = await mapRoot(found, ctx.home.env);
  if (asked === null || "problem" in source) throw missing;
  // The name is only compared. What reaches the disk is the listing's own name.
  const listed = listing(source.root).find((file) => file.name === asked);
  if (!listed) throw missing;
  const bytes = readListed(source.root, listed.name, MAX_BYTES);
  const text = textOf(bytes);
  return {
    now: ctx.nowIso(),
    name: listed.name,
    kind: listed.kind,
    bytes: bytes.length,
    lines: linesOf(text),
    text,
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/files$/,
    handle: ({ ctx, params }) => factoryFiles(ctx, params["id"] ?? ""),
  },
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/file$/,
    handle: ({ ctx, params, url }) =>
      factoryFile(ctx, params["id"] ?? "", url.searchParams.get("name")),
  },
];
