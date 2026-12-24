/**
 * The folder in which a session's own harness saves tool output that is too long for the
 * conversation, and whether a request only names files in it (decision D-refusal-reasons-4).
 *
 * Claude Code writes it to `<config>/projects/<folder>/<session id>/tool-results`: `<config>` is
 * `CLAUDE_CONFIG_DIR` of the agent's environment, else `~/.claude`; `<folder>` is the session's
 * folder with every character that is not a letter or a digit written as `-`; and the session id
 * is the one the adapter gave over ACP. No message of ACP names the folder, so an adapter whose
 * layout the runtime does not know has none.
 */
import { homedir } from "node:os";
import path from "node:path";
import type { PermissionQuery } from "./permissions.js";
import { canonicalPath } from "./permissions-paths.js";

/** The layouts the runtime knows. */
export type SavedOutputLayout = "claude-code";

/** Longer folder names end in a hash of Claude Code's own; the runtime does not guess it. */
const LONGEST_FOLDER = 200;

/** The folder of one session, its links resolved down to `projects`; undefined when not known. */
export function savedOutputFolder(
  layout: SavedOutputLayout | undefined,
  session: { id: string; cwd: string; env: NodeJS.ProcessEnv },
): string | undefined {
  if (layout === undefined || !/^[\w-]+$/.test(session.id)) return undefined;
  const folder = session.cwd.replace(/[^a-zA-Z0-9]/g, "-");
  if (folder.length > LONGEST_FOLDER) return undefined;
  const config =
    session.env["CLAUDE_CONFIG_DIR"] ??
    path.join(session.env["HOME"] ?? homedir(), ".claude");
  if (!path.isAbsolute(config)) return undefined;
  // What is below `projects` is not resolved: a link in its place leads somewhere else.
  const projects = canonicalPath(path.join(config, "projects"));
  return path.join(projects, folder, session.id, "tool-results");
}

/** Whether `query` is a file tool's read and every file it names is in `folder`, links resolved. */
export function readsSavedOutput(
  query: PermissionQuery,
  folder: string | undefined,
): boolean {
  if (folder === undefined || query.kind !== "read") return false;
  if (query.command !== undefined || query.paths.length === 0) return false;
  return query.paths.every(
    (file) =>
      path.isAbsolute(file) &&
      canonicalPath(file).startsWith(folder + path.sep),
  );
}
