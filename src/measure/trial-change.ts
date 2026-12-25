import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { git } from "./trial-git.js";
import type { TrialPart, TrialWorkspace } from "./trial-workspace.js";

/**
 * The change of a benchmark trial: what its agent made of the starting commit, as a patch for each
 * repository, and that patch put into another copy.
 *
 * The files are read through a repository of the runtime's own, made for the moment. The one the
 * agent worked in decides nothing about them: what it committed, staged, configured or excluded
 * there is the agent's. What git ignores is no part of the change, unless the agent has it tracked.
 */

/** The tree without a file, which every git repository knows. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const NO_MODE = "000000";
const NO_ID = "0".repeat(40);

/** What a file is in a tree: its mode and the id of its text. */
interface FileState {
  mode: string;
  id: string;
}

/** A path that differs from the starting commit. */
interface ChangedFile {
  path: string;
  before: FileState;
  after: FileState;
}

/** What the factory's setup had made of the starting commit, by part and path, before the agent began. */
export type SetupTraces = ReadonlyMap<string, ReadonlyMap<string, FileState>>;

/** One patch of a change, in a file of its own. */
export interface TrialPatch {
  /** The part it belongs to (`TrialPart.name`). */
  name: string;
  key: string;
  file: string;
}

/** The agent's change of a whole trial. */
export interface TrialChange {
  patches: TrialPatch[];
  /** The paths it touches, seen from the folder the checks run in. */
  paths: string[];
  /** Names of the parts it touches. */
  parts: Set<string>;
  /** What of the copy could not be read into the change. */
  problems: string[];
}

/** One reading of a part: git, set to the runtime's own repository over the part's files. */
interface Reading {
  git: (args: readonly string[], input?: string) => Promise<string>;
  /** The tree the part started from. */
  start: string;
  problems: string[];
}

/** Reads the files of `part` as they are now, and gives `use` the reading; `folder` is removed after. */
async function reading<T>(
  part: TrialPart,
  folder: string,
  use: (reading: Reading) => Promise<T>,
): Promise<T> {
  mkdirSync(dirname(folder), { recursive: true });
  try {
    await git(dirname(folder), [
      "init",
      "--quiet",
      "--template=",
      "--object-format=sha1",
      folder,
    ]);
    const own = join(folder, ".git");
    const env = {
      GIT_DIR: own,
      GIT_WORK_TREE: part.dir,
      GIT_INDEX_FILE: join(own, "index"),
    };
    const at: Reading = {
      git: (args, input) =>
        git(part.dir, args, input === undefined ? { env } : { env, input }),
      start: part.start?.commit ?? EMPTY_TREE,
      problems: [],
    };
    if (part.start !== undefined) {
      const { checkout, commit } = part.start;
      const objects = resolve(
        checkout,
        (await git(checkout, ["rev-parse", "--git-path", "objects"])).trim(),
      );
      mkdirSync(join(own, "objects", "info"), { recursive: true });
      writeFileSync(join(own, "objects", "info", "alternates"), `${objects}\n`);
      await at.git(["read-tree", commit]);
    }
    await addFiles(part, at);
    return await use(at);
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Puts the part's files into the reading: all but the ignored, and the ignored ones the agent tracks. */
async function addFiles(part: TrialPart, at: Reading): Promise<void> {
  try {
    await at.git(["add", "--all", "--ignore-errors", "."]);
  } catch (error) {
    // The files git could read are in; the others are named, so the grade is not a silent guess.
    at.problems.push(
      `not every file of ${part.key} could be read into the change: ${lastLine(error)}`,
    );
  }
  if (part.start === undefined) return;
  let tracked: string;
  try {
    tracked = await git(part.dir, [
      "ls-files",
      "-z",
      "--cached",
      "--ignored",
      "--exclude-standard",
    ]);
  } catch {
    return; // The agent broke its repository: what is ignored stays out.
  }
  const there = split(tracked).filter((path) =>
    existsSync(join(part.dir, path)),
  );
  if (there.length === 0) return;
  await at.git(
    [
      "--literal-pathspecs",
      "add",
      "--force",
      "--pathspec-from-file=-",
      "--pathspec-file-nul",
    ],
    `${there.join("\0")}\0`,
  );
}

function lastLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.trim().split("\n").at(-1) ?? "";
}

const split = (text: string): string[] =>
  text.split("\0").filter((entry) => entry !== "");

/** What differs from the start in the reading. */
async function changedFiles(at: Reading): Promise<ChangedFile[]> {
  const raw = split(
    await at.git([
      "diff-index",
      "--cached",
      "--raw",
      "-z",
      "--no-renames",
      "--abbrev=40",
      at.start,
    ]),
  );
  // Two entries for each file: `:<mode> <mode> <id> <id> <status>`, then its path.
  const files: ChangedFile[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [was = "", mode = "", before = "", id = ""] = (raw[i] ?? "")
      .slice(1)
      .split(" ");
    files.push({
      path: raw[i + 1] ?? "",
      before: { mode: was, id: before },
      after: { mode, id },
    });
  }
  return files;
}

/** What the setup made of each part, to be kept out of the agent's change (`changeOf`). */
export async function setupTraces(
  workspace: TrialWorkspace,
  folder: string,
): Promise<SetupTraces> {
  const traces = new Map<string, Map<string, FileState>>();
  for (const part of workspace.parts()) {
    const files = await reading(part, folder, changedFiles);
    traces.set(part.name, new Map(files.map((f) => [f.path, f.after])));
  }
  return traces;
}

/**
 * The agent's change: a patch of each part in `patchDir`, against the starting commit. A file that
 * is exactly as the setup left it is not the agent's and is left out.
 */
export async function changeOf(
  workspace: TrialWorkspace,
  traces: SetupTraces,
  at: { folder: string; patchDir: string },
): Promise<TrialChange> {
  const change: TrialChange = {
    patches: [],
    paths: [],
    parts: new Set(),
    problems: [],
  };
  mkdirSync(at.patchDir, { recursive: true });
  const parts = workspace.parts();
  for (const part of parts) {
    const file = join(at.patchDir, `${part.name}.patch`);
    const setup = traces.get(part.name);
    await reading(part, at.folder, async (read) => {
      const all = await changedFiles(read);
      const isSetup = ({ path, after }: ChangedFile): boolean => {
        const left = setup?.get(path);
        return left?.mode === after.mode && left.id === after.id;
      };
      await takeOut(read, all.filter(isSetup));
      await writePatch(read, file);
      const own = all.filter((f) => !isSetup(f)).map((f) => f.path);
      if (own.length > 0) change.parts.add(part.name);
      change.paths.push(
        ...own.map((path) =>
          parts.length > 1 ? `${part.name}/${path}` : path,
        ),
      );
      change.problems.push(...read.problems);
    });
    change.patches.push({ name: part.name, key: part.key, file });
  }
  return change;
}

/** Sets files of the reading back to what they were at the start. */
async function takeOut(
  at: Reading,
  files: readonly ChangedFile[],
): Promise<void> {
  if (files.length === 0) return;
  const lines = files.map(({ path, before }) =>
    before.mode === NO_MODE
      ? `0 ${NO_ID}\t${path}\0`
      : `${before.mode} ${before.id} 0\t${path}\0`,
  );
  await at.git(["update-index", "-z", "--index-info"], lines.join(""));
}

/** The patch, whatever this machine's git configuration says about how a diff looks. */
async function writePatch(at: Reading, file: string): Promise<void> {
  await at.git([
    "diff",
    "--cached",
    "--binary",
    "--full-index",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    `--output=${file}`,
    at.start,
  ]);
}

/** The change as a judge reads it: the patches, cut at `maxChars`, without the text of binary files. */
export function changeText(
  { patches }: Pick<TrialChange, "patches">,
  maxChars = 40_000,
): string {
  const text = patches
    .map(({ key, file }) => {
      const diff = readFileSync(file, "utf8").replace(
        /^GIT binary patch\n(?:(?!diff --git ).*\n?)*/gm,
        "(a binary file)\n",
      );
      return `# ${key}\n${diff.trim() === "" ? "(no changes)" : diff}`;
    })
    .join("\n");
  return text.length > maxChars
    ? `${text.slice(0, maxChars)}\n[... diff cut at ${maxChars} characters ...]`
    : text;
}

/** Puts the patches of a change into a fresh copy, new files as tracked ones. */
export async function applyChange(
  workspace: TrialWorkspace,
  patches: readonly Pick<TrialPatch, "name" | "file">[],
): Promise<void> {
  for (const part of workspace.parts()) {
    const patch = patches.find((p) => p.name === part.name);
    if (patch === undefined || statSync(patch.file).size === 0) continue;
    // A folder that is no repository must not be taken for a part of one that lies above it.
    const env = { GIT_CEILING_DIRECTORIES: dirname(part.dir) };
    await git(
      part.dir,
      [
        "apply",
        "--binary",
        "--whitespace=nowarn",
        ...(part.start === undefined ? [] : ["--index"]),
        patch.file,
      ],
      { env },
    );
  }
}
