/**
 * The conversations agent programs keep in the person's home, for a trial that is graded by hidden
 * files: the agents that made the original changes left theirs there. The trial's agents find none
 * of them, and still write and resume their own.
 *
 * - **Claude Code** keeps one folder for each working folder in `projects`. All of it is hidden but
 *   the folder of the trial's own copy.
 * - **Codex** keeps every conversation in `sessions`, by date. The trial gets a home of its own
 *   (`CODEX_HOME`) in its folder, with a link to everything else of the person's: the sign-in and
 *   the configuration are the same files.
 */
import { existsSync, mkdirSync, readdirSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AdapterStart } from "../harness/launch.js";
import { canonicalPath } from "../harness/permissions-paths.js";
import { TrialSetupError } from "../measure/trial-workspace.js";

/** Longer folder names end in a hash of Claude Code's own; the runtime does not guess it. */
const LONGEST_FOLDER = 200;

/** Where Codex keeps conversations; what it writes there again is the trial's own. */
const CODEX_CONVERSATIONS = ["sessions", "archived_sessions"];
/** Files that name conversations or quote them. */
const CODEX_INDEX = /^history\.jsonl$|\.sqlite/;

interface Conversations {
  /** The start, with what the program needs to find the trial's own. */
  start: AdapterStart;
  hide: string[];
  work: string[];
}

/** The name Claude Code gives the folder of the conversations held in `cwd`. */
function claudeFolder(cwd: string): string {
  const name = cwd.replace(/[^a-zA-Z0-9]/g, "-");
  if (name.length > LONGEST_FOLDER)
    throw new TrialSetupError(
      `the path of the trial's copy is too long to tell its conversations from earlier ones (${name.length} characters, at most ${LONGEST_FOLDER}): use a shorter OFS_HOME`,
    );
  return name;
}

/** The trial's own folder in Claude Code's `projects`, made so that it can be shown again. */
function claude(
  config: string,
  cwd: string,
): Pick<Conversations, "hide" | "work"> {
  if (!existsSync(config)) return { hide: [], work: [] };
  const projects = join(config, "projects");
  const own = [...new Set([cwd, canonicalPath(cwd)])].map((path) =>
    join(projects, claudeFolder(path)),
  );
  for (const folder of own) mkdirSync(folder, { recursive: true });
  return { hide: [projects], work: own };
}

/** A home for Codex in `folder`: the person's, without the conversations. */
function codexHome(person: string, folder: string): void {
  mkdirSync(join(folder, "sessions"), { recursive: true });
  const there = new Set(readdirSync(folder));
  for (const name of readdirSync(person)) {
    if (there.has(name) || CODEX_INDEX.test(name)) continue;
    if (CODEX_CONVERSATIONS.includes(name)) continue;
    symlinkSync(join(person, name), join(folder, name));
  }
}

/**
 * What to hide of the conversations in the person's home, what to show of them again, and how the
 * program is started to find its own. `trial` is the trial's folder, removed when it ends.
 */
export function ownConversations(
  start: AdapterStart,
  trial: string,
  env: NodeJS.ProcessEnv,
): Conversations {
  const all = { ...env, ...start.env };
  const home = all["HOME"] ?? homedir();
  const ofClaude = claude(
    all["CLAUDE_CONFIG_DIR"] ?? join(home, ".claude"),
    start.cwd,
  );
  const person = all["CODEX_HOME"] ?? join(home, ".codex");
  if (!existsSync(person)) return { start, ...ofClaude };
  const own = join(trial, "codex");
  codexHome(person, own);
  return {
    start: {
      ...start,
      command: "/usr/bin/env",
      args: [`CODEX_HOME=${own}`, start.command, ...start.args],
    },
    hide: [
      ...ofClaude.hide,
      ...CODEX_CONVERSATIONS.map((name) => join(person, name)),
    ],
    work: [...ofClaude.work, own],
  };
}
