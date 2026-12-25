/**
 * Writes an automation's file in the factory's folder, for a person at the control room
 * (docs/ui.md, "Acting from the page"): switches one on or off, and adds a new one. It writes the
 * working copy and commits nothing, so the person's own commit keeps it with the factory. A factory
 * read from a branch is refused: a file in its folder would change nothing that runs.
 *
 * Each act is prepared first, which changes nothing, and written by the function that gives: the
 * caller records in between what is about to change.
 */
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isMap, isScalar, parseDocument } from "yaml";
import { shortId } from "../exec/ids.js";
import { entryKind, normaliseNewlines, walkPath } from "../load/fs.js";
import { parseMarkdownWithFrontmatter } from "../load/frontmatter.js";
import { isEnabled } from "../load/poll.js";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import type { RegisteredFactory } from "../registry/config.js";
import { chooseFactory } from "./choose-factory.js";
import { checkDraft, type DraftFile } from "./draft.js";
import { stageRefusal } from "./entry-stage.js";
import { assertHuman } from "./human.js";
import type { Runtime } from "./runtime.js";

/** The file cannot be written as asked; the message names no folder of this machine. */
export class AutomationFileError extends Error {}
/** The factory has no such automation. */
export class NoAutomationError extends AutomationFileError {}
/** The factory is read from a branch, so no file in its folder is one that runs. */
export class ReadFromBranchError extends AutomationFileError {}

const FOLDER = "automations";

async function writable(
  runtime: Runtime,
  factory: string,
): Promise<RegisteredFactory> {
  const entry = await chooseFactory(runtime, factory);
  if (entry.source !== undefined)
    throw new ReadFromBranchError(
      `${entry.name} is read from the branch ${entry.source.branch}, so a file written in its folder changes nothing that runs: change the file on that branch, or have the factory read from its folder (Settings, Machine)`,
    );
  return entry;
}

const readBack = (text: string) =>
  parseMarkdownWithFrontmatter(
    normaliseNewlines(text.replace(/^﻿/, "")),
    "",
    [],
  );

/**
 * The text with `enabled` as asked and every other character as it was: the value in its place, or
 * a first line of the frontmatter where the file does not say it. Undefined for a file whose form
 * this cannot edit; what was written is read back, so none is half changed.
 */
export function withEnabled(text: string, on: boolean): string | undefined {
  const open = /^﻿?---[ \t]*(?:\r\n|\r|\n)/.exec(text)?.[0];
  const before = readBack(text);
  if (open === undefined || before === undefined) return undefined;
  const rest = text.slice(open.length);
  const close = /^---[ \t]*$/m.exec(rest)?.index ?? 0;
  const root = parseDocument(rest.slice(0, close)).contents;
  const pair = isMap(root)
    ? root.items.find(({ key }) => isScalar(key) && key.value === "enabled")
    : undefined;
  let after: string;
  if (pair === undefined) {
    const eol = /[\r\n]+$/.exec(open)?.[0] ?? "\n";
    after = `${open}enabled: ${on}${eol}${rest}`;
  } else {
    const range = isScalar(pair.value) ? pair.value.range : undefined;
    if (!range) return undefined;
    after = `${open}${rest.slice(0, range[0])}${on}${rest.slice(range[1])}`;
  }
  const asked = { data: { ...before.data, enabled: on }, body: before.body };
  return isDeepStrictEqual(readBack(after), asked) ? after : undefined;
}

export interface SwitchPlan {
  readonly entry: RegisteredFactory;
  /** False where the file says so already; `write` then has nothing to do. */
  readonly changes: boolean;
  readonly write: () => void;
}

/** Prepares switching an automation on or off in its file. */
export async function planSwitch(
  runtime: Runtime,
  factory: string,
  { automation, on }: { automation: string; on: boolean },
): Promise<SwitchPlan> {
  assertHuman(runtime, "switch an automation on or off");
  const entry = await writable(runtime, factory);
  const file = `${FOLDER}/${automation}/automation.md`;
  // The name comes from outside: it is one folder, and nothing on the way is a link.
  if (
    /[/\\]|^\./.test(automation) ||
    walkPath(entry.path, file).kind !== "file"
  )
    throw new NoAutomationError(
      `${automation} is no automation of ${entry.name}`,
    );
  const path = join(entry.path, file);
  const text = readFileSync(path, "utf8");
  const doc = readBack(text);
  if (doc !== undefined && isEnabled(doc.data) === on)
    return { entry, changes: false, write: () => {} };
  const next = withEnabled(text, on);
  if (next === undefined)
    throw new AutomationFileError(
      `${file} is written in a way that cannot be changed here: set enabled: ${on} in it yourself`,
    );
  const write = () => {
    // Before the file: times that passed while it was off are then not late when it is on.
    if (on) runtime.store(entry).automations.forget(automation);
    const temporary = join(dirname(path), `.${shortId("switch")}`);
    try {
      writeFileSync(temporary, next, { mode: lstatSync(path).mode });
      if (readFileSync(path, "utf8") !== text)
        throw new AutomationFileError(
          `${file} was changed meanwhile: look at it again, and switch it then`,
        );
      renameSync(temporary, path);
    } finally {
      rmSync(temporary, { force: true });
    }
  };
  return { entry, changes: true, write };
}

/** Why a new automation is not written: it is about its name, its stage, or a place in its file. */
export type AutomationProblem =
  | { readonly about: "name" | "stage" | "factory"; readonly message: string }
  | { readonly about: "file"; readonly diagnostic: Diagnostic };

/** The factory has an automation in this folder: a new one never writes over it. */
export const nameTaken = (automation: string): AutomationProblem => ({
  about: "name",
  message: `The factory has an automation in ${FOLDER}/${automation} already. Choose another name.`,
});

export interface NewAutomation {
  /** Its folder under `automations/`. */
  readonly automation: string;
  /** What it is shown as. */
  readonly name: string;
  readonly file: DraftFile;
  /** The stage its tasks start at. */
  readonly stage: string | undefined;
}

/** The folder of another automation that is shown under this name. */
function sameName(
  effective: EffectiveFactory | undefined,
  { automation, name }: NewAutomation,
): string | undefined {
  const same = (text: unknown) =>
    String(text).trim().toLowerCase() === name.trim().toLowerCase();
  return Object.entries(effective?.loaded.automations ?? {}).find(
    ([folder, { data }]) =>
      folder !== automation && same(data["displayName"] ?? folder),
  )?.[0];
}

export interface CreatePlan {
  readonly entry: RegisteredFactory;
  /** Everything that keeps it from being written; `write` is only for a plan without any. */
  readonly problems: readonly AutomationProblem[];
  /** Adds the file; false when an automation took its folder meanwhile, and nothing was written. */
  readonly write: () => boolean;
}

/** The folder appears in one step, with its file in it; nothing is written over. */
function addFolder(root: string, { automation, file }: NewAutomation): boolean {
  const folder = join(root, FOLDER);
  if (entryKind(folder, automation) !== "missing") return false;
  // The loader leaves out what begins with a dot, so one that is left behind harms nothing.
  const temporary = join(folder, `.${shortId("new")}`);
  try {
    mkdirSync(temporary, { recursive: true });
    writeFileSync(join(temporary, "automation.md"), file.text);
    // The system refuses it where the folder is there by now with something in it.
    renameSync(temporary, join(folder, automation));
    return true;
  } catch (error) {
    if (entryKind(folder, automation) !== "missing") return false;
    throw error;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

/** Prepares adding an automation: the factory is validated with it, in a copy. */
export async function planCreate(
  runtime: Runtime,
  factory: string,
  asked: NewAutomation,
): Promise<CreatePlan> {
  assertHuman(runtime, "add an automation");
  const entry = await writable(runtime, factory);
  const { automation, file, stage } = asked;
  const at = entryKind(entry.path, FOLDER);
  if (at !== "dir" && at !== "missing")
    throw new AutomationFileError(
      `${FOLDER} of ${entry.name} is not a folder of its own, so no file is written in it`,
    );
  const write = () => addFolder(entry.path, asked);
  if (entryKind(join(entry.path, FOLDER), automation) !== "missing")
    return { entry, problems: [nameTaken(automation)], write };
  const { diagnostics, effective } = await checkDraft(runtime, factory, file);
  const problems: AutomationProblem[] = [];
  const same = sameName(effective, asked);
  if (same !== undefined)
    problems.push({
      about: "name",
      message: `${FOLDER}/${same} is shown under this name already. Choose another name.`,
    });
  const errors = diagnostics.filter(({ severity }) => severity === "error");
  const before = errors.filter((d) => d.before).length;
  if (before > 0)
    problems.push({
      about: "factory",
      message: `The factory does not validate without this file either: ${before === 1 ? "1 error" : `${before} errors`} of its own, which the Blueprint lists. Nothing is written until they are gone.`,
    });
  for (const diagnostic of errors)
    if (!diagnostic.before) problems.push({ about: "file", diagnostic });
  if (effective !== undefined && stage !== undefined && errors.length === 0) {
    const refused = stageRefusal({ entry, effective }, stage);
    if (refused !== undefined)
      problems.push({ about: "stage", message: refused });
  }
  return { entry, problems, write };
}
