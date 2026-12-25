/**
 * The scratch folder of a task as a person meets it: where it is and how much it holds (`ofs show`,
 * `ofs doctor`), and its removal with the task's workspace (`ofs clean`). Making it is
 * `src/exec/scratch.ts`.
 */
import { existsSync, lstatSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { taskScratchPath } from "../exec/scratch.js";
import type { Store } from "../exec/store.js";
import { describeError } from "../harness/errors.js";
import { loggedWorktrees } from "../registry/task-worktrees.js";

/** A task's scratch folder that is there. */
export interface ScratchFolder {
  path: string;
  /** The sizes of the files in it, added up. */
  bytes: number;
}

/** What became of it when the task was cleaned. */
export interface RemovedScratch extends ScratchFolder {
  result: "removed" | "failed";
  reason?: string;
}

/** The sizes of the files below `dir`. No link is followed; what goes away meanwhile is left out. */
function bytesIn(dir: string): number {
  let bytes = 0;
  const folders = [dir];
  for (let at = folders.pop(); at !== undefined; at = folders.pop()) {
    try {
      for (const entry of readdirSync(at, { withFileTypes: true })) {
        const path = join(at, entry.name);
        if (entry.isDirectory()) folders.push(path);
        else bytes += lstatSync(path, { throwIfNoEntry: false })?.size ?? 0;
      }
    } catch {
      // Gone since it was listed, or not ours to read.
    }
  }
  return bytes;
}

/** The scratch folder of a task and what it holds; undefined when there is none. */
export function taskScratch(
  store: Store,
  taskId: string,
): ScratchFolder | undefined {
  const { logged = [] } = loggedWorktrees(store, taskId);
  const path = taskScratchPath(store.paths, taskId, logged.length > 0);
  return existsSync(path) ? { path, bytes: bytesIn(path) } : undefined;
}

/**
 * Removes the scratch folder of a task; undefined when there is none. A removal that stopped
 * halfway leaves a folder the next one finds.
 */
export async function removeScratch(
  store: Store,
  taskId: string,
): Promise<RemovedScratch | undefined> {
  const found = taskScratch(store, taskId);
  if (found === undefined) return undefined;
  try {
    await rm(found.path, { recursive: true, force: true, maxRetries: 3 });
    return { ...found, result: "removed" };
  } catch (error) {
    return { ...found, result: "failed", reason: describeError(error) };
  }
}

/** A task's record with its scratch folder. */
export interface WithScratch {
  /**
   * Set by `ofs show` alone: adding up a folder is too slow for the page of the control room, which
   * asks for the same task again and again.
   */
  scratch?: ScratchFolder;
}

export function noteScratch(
  task: WithScratch & { id: string },
  store: Store,
): void {
  const found = taskScratch(store, task.id);
  if (found !== undefined) task.scratch = found;
}

/** The line of `ofs show`; empty for a task without the folder. */
export function scratchText(found: ScratchFolder | undefined): string {
  return found === undefined
    ? ""
    : `  scratch folder: ${found.path} (${sizeText(found.bytes)})\n`;
}

const UNITS = ["kB", "MB", "GB", "TB"];

/** A number of bytes as a person reads it: `812 B`, `1.4 GB`. */
export function sizeText(bytes: number): string {
  let size = bytes;
  let unit = "B";
  for (const next of UNITS) {
    if (size < 1000) break;
    size /= 1000;
    unit = next;
  }
  return `${unit === "B" ? size : size.toFixed(1)} ${unit}`;
}
