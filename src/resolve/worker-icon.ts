/**
 * Which icon a worker has in the control room: the one its file names (`x-ofs.ui.icon`), else the
 * one of its role, else the robot. `ofs validate`, the factory's map and the route that sends a
 * worker's own picture all ask here, so they cannot disagree. See docs/architecture.md, "Worker
 * icons".
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import {
  iconOfRole,
  ROBOT,
  WORKER_ICONS,
  type WorkerIconName,
  workerIconNamed,
} from "../app/worker-icons.js";
import { diag } from "../load/codes.js";
import { walkPath } from "../load/fs.js";
import { isObject, isString } from "../load/json.js";
import type {
  Diagnostic,
  EffectiveFactory,
  EffectiveWorker,
} from "../model/types.js";
import { workerRole } from "../review/roles.js";
import { insideRoot } from "./prompt-file.js";

/** The most bytes of a worker's own picture. */
export const MAX_PICTURE_BYTES = 256 * 1024;

/** The kinds of picture a worker may have, by the ending of the file's name. */
const PICTURE_TYPES = [
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
] as const;

export const pictureType = (name: string): string | undefined =>
  PICTURE_TYPES.find(([ending]) => name.toLowerCase().endsWith(ending))?.[1];

export interface WorkerIcon {
  /** An icon of the control room; the robot beside a `picture`, for who cannot draw that. */
  name: WorkerIconName;
  /** Where it is from: the worker's file, its role, or neither. */
  from: "file" | "role" | "none";
  /** The worker's own picture, drawn in place of the icon: its name in the worker's folder. */
  picture?: string;
  /** Why the icon the file names is not drawn, when it is not. */
  problem?: string;
}

/** Whether a value names a file and no icon: no icon's name has a dot or a slash. */
const namesFile = (value: string): boolean => /[./\\]/.test(value);

/** The picture `value` names in the worker's folder, or why it cannot be shown. */
function pictureOf(
  root: string,
  worker: EffectiveWorker,
  value: string,
): { picture: string } | { problem: string } {
  if (!worker.local)
    return { problem: "the worker has no folder in this factory" };
  const picture = insideRoot(value);
  if (picture === undefined)
    return { problem: "the path leaves the worker's own folder" };
  if (pictureType(picture) === undefined)
    return { problem: "a picture is an .svg or a .png file" };
  const name = `workers/${worker.id}/${picture}`;
  const { kind } = walkPath(root, name);
  if (kind === "symlink")
    return { problem: "it is a symlink, or below one; none is followed" };
  if (kind !== "file")
    return { problem: "there is no such file in the worker's folder" };
  const size = lstatSync(join(root, ...name.split("/")), {
    throwIfNoEntry: false,
  })?.size;
  if (size === undefined || size > MAX_PICTURE_BYTES)
    return { problem: `the file is over ${MAX_PICTURE_BYTES / 1024} KB` };
  return { picture };
}

/** What the worker's file names, whose shape the schema has accepted. */
function named(worker: EffectiveWorker): string | undefined {
  const xofs = worker.ext["x-ofs"];
  const ui = isObject(xofs) ? xofs["ui"] : undefined;
  const icon = isObject(ui) ? ui["icon"] : undefined;
  return isString(icon) ? icon : undefined;
}

export function workerIcon(root: string, worker: EffectiveWorker): WorkerIcon {
  const value = named(worker);
  if (value !== undefined) {
    const name = workerIconNamed(value);
    if (name !== undefined) return { name, from: "file" };
    const own = namesFile(value)
      ? pictureOf(root, worker, value)
      : {
          problem: `no icon has that name; there are ${WORKER_ICONS.join(", ")}`,
        };
    return { name: ROBOT, from: "file", ...own };
  }
  for (const role of [workerRole(worker), worker.role]) {
    const name = role === undefined ? undefined : iconOfRole(role);
    if (name !== undefined) return { name, from: "role" };
  }
  return { name: ROBOT, from: "none" };
}

/** A warning for each worker whose file names an icon that cannot be drawn. */
export function checkWorkerIcons(effective: EffectiveFactory): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const worker of Object.values(effective.workers)) {
    const { problem } = workerIcon(effective.root, worker);
    if (problem === undefined) continue;
    out.push(
      diag(
        "x-ofs/unknown-icon",
        `worker ${worker.id}: x-ofs.ui.icon is ${JSON.stringify(named(worker))}, which cannot be drawn, so the worker has the robot: ${problem}`,
        worker.local
          ? {
              file: `workers/${worker.id}/worker.md`,
              pointer: "/x-ofs/ui/icon",
            }
          : {},
      ),
    );
  }
  return out;
}
