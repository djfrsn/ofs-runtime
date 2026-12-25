/**
 * The places outside the workspace that a stage's turn may work in, whatever else its kind keeps
 * it from: the task's scratch folder (`src/exec/scratch.ts`) and the machine's own temporary
 * folder. The policy counts both as inside the workspace. Such a turn is also told where the files
 * of the factory's tasks are, which it may read (`permissions-tasks.ts`).
 */
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { factoryTaskFolders, SCRATCH_ENV } from "../exec/scratch.js";
import { SCRATCH_HINT } from "../model/commands.js";
import type {
  PermissionDecision,
  PermissionPolicy,
  PermissionQuery,
} from "./permissions.js";
import { commandPaths, isBeside, locate } from "./permissions-paths.js";

/**
 * The machine's temporary folders, and the one its config gives the agent (`configured`). A
 * variable that is empty or relative, or that names the root or the home, names none.
 */
function temporaryFolders(configured: string | undefined): string[] {
  return ["/tmp", tmpdir(), configured ?? ""]
    .filter((p) => path.isAbsolute(p))
    .map((p) => path.resolve(p))
    .filter((p) => p !== path.parse(p).root && p !== homedir());
}

/**
 * `command` with a variable of the runtime's own written out, so that `$OFS_SCRATCH/old` is read as
 * the folder it is. Not when the line names the variable in another way: it may set it.
 */
function writtenOut(command: string, name: string, value: string): string {
  if (new RegExp(`(?<!\\$|\\$\\{)\\b${name}\\b`).test(command)) return command;
  const used = new RegExp(`\\$(?:${name}\\b|\\{${name}\\})`, "g");
  return command.replace(used, () => value);
}

/**
 * The request of a turn that has a scratch folder: with these places, and its variables written out.
 * `configured` is the `TMPDIR` the machine's config gives the agent; without one it is the folder.
 * One that names no folder stays as written, and a command with it is judged as with any variable.
 */
export function withScratch(
  query: PermissionQuery,
  scratch: string | undefined,
  configured: string | undefined,
): PermissionQuery {
  if (scratch === undefined) return query;
  const placed = {
    ...query,
    scratch,
    temporary: temporaryFolders(configured),
    tasks: factoryTaskFolders(scratch),
  };
  if (query.command === undefined) return placed;
  const tmp = configured ?? scratch;
  const own = writtenOut(query.command, SCRATCH_ENV, scratch);
  const command = path.isAbsolute(tmp) ? writtenOut(own, "TMPDIR", tmp) : own;
  if (command === query.command || query.kind !== "execute") return placed;
  const read = new Set(commandPaths(query.command));
  const stated = query.paths.filter((p) => !read.has(p));
  return { ...placed, command, paths: [...stated, ...commandPaths(command)] };
}

/** Whether a request names paths, and every one of them is in one of these places. */
export const onlyBeside = (query: PermissionQuery): boolean =>
  query.paths.length > 0 && query.paths.every((p) => isBeside(p, query));

/** The decision; a refusal for where the request reaches also says where the scratch folder is. */
export function namingScratch(
  decision: PermissionDecision,
  policy: PermissionPolicy,
  query: PermissionQuery,
): PermissionDecision {
  if (decision.action === "allow" || query.scratch === undefined)
    return decision;
  const rule =
    decision.rule === undefined ? undefined : policy.rules[decision.rule];
  const forPlace =
    decision.by === "turn" ||
    (rule === undefined
      ? locate(query) === "outside"
      : rule.location === "outside" || rule.wholeLine === true);
  return forPlace
    ? {
        ...decision,
        reason: `${decision.reason}${SCRATCH_HINT}${query.scratch}`,
      }
    : decision;
}
