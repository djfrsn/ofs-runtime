/**
 * The files of a factory's folder that its commands run (docs/execution.md, "Which files a command
 * runs"). A command of the blueprint that names the factory's folder by its absolute path runs a
 * script the digest would otherwise not cover. When one does, the folder's files are read with the
 * factory (`folderOf`), kept with its copy, and written out again for the tasks of that copy, whose
 * commands then name the written folder (`onKeptFolder`).
 *
 * A command is any text under an extension field of the blueprint: a check, an `openIf`, a command
 * stage, a step of `x-ofs.setup` and `x-ofs.finally`, with its `cwd` and `env`. A prompt is not.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { isObject, isString } from "../load/json.js";
import type {
  EffectiveFactory,
  ExpandedBlueprint,
  FactoryFolder,
  Json,
  JsonObject,
  Scope,
  Stage,
} from "../model/types.js";
import type { Store } from "./store.js";

/** More than this is not a folder of scripts: the factory is refused, with what to do. */
const MAX_FILES = 2000;
const MAX_BYTES = 20 * 1024 * 1024;

/** A command names the factory's folder, and the folder is too large to be kept. */
export class FolderTooLargeError extends Error {}

type Change = (text: string) => string;

const inFields = (ext: JsonObject, change: Change): JsonObject =>
  Object.fromEntries(
    Object.entries(ext).map(([key, value]) => [key, inValue(value, change)]),
  );

function inValue(value: Json, change: Change): Json {
  if (isString(value)) return change(value);
  if (Array.isArray(value)) return value.map((item) => inValue(item, change));
  return isObject(value) ? inFields(value, change) : value;
}

const inEach = <T extends { ext: JsonObject }>(
  list: readonly T[],
  change: Change,
): T[] =>
  list.map((one) => Object.assign({}, one, { ext: inFields(one.ext, change) }));

function inStage(stage: Stage, change: Change): Stage {
  const own = {
    ext: inFields(stage.ext, change),
    gates: inEach(stage.gates, change),
    to: inEach(stage.to, change),
  };
  return stage.kind === "scope"
    ? { ...stage, ...own, scope: inScope(stage.scope, change) }
    : { ...stage, ...own };
}

function inScope(scope: Scope, change: Change): Scope {
  const stages = Object.entries(scope.stages).map(([name, stage]) => [
    name,
    inStage(stage, change),
  ]);
  return {
    ...scope,
    start: inEach(scope.start, change),
    stages: Object.fromEntries(stages),
  };
}

/** The blueprint with `change` applied to every text of its extension fields. */
const mapCommands = (
  { root, ext }: ExpandedBlueprint,
  change: Change,
): ExpandedBlueprint => ({
  root: inScope(root, change),
  ext: inFields(ext, change),
});

/** Matches one of the folders as a whole path: not `/a/factory-2`, nor `/b/a/factory`, for `/a/factory`. */
function naming(folders: readonly string[]): RegExp {
  const names = folders
    .flatMap((folder) => [folder, folder.replaceAll("\\", "/")])
    .toSorted((a, b) => b.length - a.length)
    .map((name) => name.replaceAll(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`));
  return new RegExp(
    String.raw`(?<![\p{L}\p{N}_.-])(?:${names.join("|")})(?![\p{L}\p{N}_.-])`,
    "gu",
  );
}

const sha256 = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

/** Every file below `root`. `.git` is left out; `node_modules` and a linked folder stay links. */
function filesBelow(root: string): Pick<FactoryFolder, "files" | "links"> {
  const files: FactoryFolder["files"] = [];
  const links: FactoryFolder["links"] = [];
  let bytes = 0;
  const visit = (folder: string): void => {
    const entries = readdirSync(join(root, folder), { withFileTypes: true });
    for (const entry of entries.toSorted((a, b) =>
      a.name < b.name ? -1 : 1,
    )) {
      if (entry.name === ".git") continue;
      const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
      const full = join(root, path);
      // A link that leads nowhere is not a file a command could run.
      const found = statSync(full, { throwIfNoEntry: false });
      if (found?.isDirectory() === true) {
        if (entry.name === "node_modules" || entry.isSymbolicLink())
          links.push({ path, to: realpathSync(full) });
        else visit(path);
      } else if (found?.isFile() === true) {
        bytes += found.size;
        if (files.length >= MAX_FILES || bytes > MAX_BYTES)
          throw new FolderTooLargeError(
            `a command names the factory's folder, so the folder is kept for the tasks that run it, and it holds more than ${MAX_FILES} files or ${MAX_BYTES / 1024 / 1024} MB; keep the factory and its scripts in a folder of their own`,
          );
        const base64 = readFileSync(full).toString("base64");
        const executable = (found.mode & 0o111) !== 0;
        files.push({ path, executable, base64, sha256: sha256(base64) });
      }
    }
  };
  visit("");
  return { files, links };
}

/**
 * The files of the factory's folder, read from `root`, when a command of the blueprint names the
 * folder; undefined when none does. `registered` is the path a person knows the folder by: for a
 * factory read from a branch, `root` is the copy of the commit.
 */
export function folderOf(
  factory: EffectiveFactory,
  registered: string,
  root: string,
): FactoryFolder | undefined {
  if (factory.blueprint === undefined) return undefined;
  const at = new Set([registered]);
  try {
    at.add(realpathSync(registered));
  } catch {
    // A branch's factory may have no folder in the checkout.
  }
  const names = naming([...at]);
  let named = false;
  mapCommands(factory.blueprint, (text) => {
    named ||= text.search(names) !== -1;
    return text;
  });
  return named ? { at: [...at], ...filesBelow(root) } : undefined;
}

/** Whether `dir` holds every file as it was kept. */
function whole(dir: string, { files }: FactoryFolder): boolean {
  try {
    return files.every(
      (file) =>
        readFileSync(join(dir, file.path)).toString("base64") === file.base64,
    );
  } catch {
    return false;
  }
}

/** Writes the kept files to `dir`, whole or not at all, for this user alone: one may hold a secret. */
function write(dir: string, folder: FactoryFolder): void {
  const tmp = `${dir}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    mkdirSync(tmp, { recursive: true });
    for (const { path, base64, executable } of folder.files) {
      const file = join(tmp, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(base64, "base64"), {
        mode: executable ? 0o700 : 0o600,
      });
    }
    for (const { path, to } of folder.links) {
      mkdirSync(dirname(join(tmp, path)), { recursive: true });
      symlinkSync(to, join(tmp, path), "junction");
    }
    rmSync(dir, { recursive: true, force: true });
    renameSync(tmp, dir);
  } catch (error) {
    rmSync(tmp, { recursive: true, force: true });
    // Another process may have written it in the meantime.
    if (!whole(dir, folder)) throw error;
  }
}

/**
 * The factory with its commands on the kept files: the folder is written below the factory's state
 * unless it is there already, and every command that names the factory's folder names that one.
 */
export function onKeptFolder(
  store: Store,
  factory: EffectiveFactory,
): EffectiveFactory {
  const { folder, blueprint } = factory;
  if (folder === undefined || blueprint === undefined) return factory;
  const id = sha256(
    JSON.stringify([
      folder.links,
      folder.files.map((file) => [file.path, file.executable, file.sha256]),
    ]),
  );
  const dir = join(store.paths.dir, "factory-files", id.slice(0, 16));
  if (!whole(dir, folder)) write(dir, folder);
  const names = naming(folder.at);
  return {
    ...factory,
    blueprint: mapCommands(blueprint, (text) =>
      text.replaceAll(names, () => dir),
    ),
  };
}
