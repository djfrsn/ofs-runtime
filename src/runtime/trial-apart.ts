/**
 * What the agents of a benchmark trial are kept from: the later history in the checkouts of the
 * machine, and the runtime's own state, with what earlier trials kept, by the permission policy.
 * In a suite with hidden files a sandbox keeps them from both, from the exam in the factory's
 * folder, and from the conversations of earlier agents (`trial-conversations.ts`).
 */
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, sep } from "node:path";
import { claudeAdapterEntry } from "../harness/adapters.js";
import type { AdapterLaunch } from "../harness/launch.js";
import { canonicalPath } from "../harness/permissions-paths.js";
import { confined, sandboxProblem } from "../harness/sandbox.js";
import { trialCopyOf } from "../measure/paths.js";
import type { TrialIsolation } from "../measure/trial-facts.js";
import { ownConversations } from "./trial-conversations.js";

function gitLines(folder: string, args: readonly string[]): string[] {
  try {
    return execFileSync("git", [...args], {
      cwd: folder,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).split("\n");
  } catch {
    return []; // No repository: the folder itself is all there is.
  }
}

/**
 * The folders, and of each that is in a git repository the whole of it: its object store and every
 * working tree, which hold the same files. Without a folder the person's home is in, since the
 * agent's sign-in is there.
 */
export function wholeRepositories(
  folders: readonly string[],
  person: string = homedir(),
): string[] {
  const home = canonicalPath(person);
  const all = folders.flatMap((folder) => [
    folder,
    ...gitLines(folder, ["worktree", "list", "--porcelain"])
      .filter((line) => line.startsWith("worktree "))
      .map((line) => line.slice("worktree ".length)),
    ...gitLines(folder, [
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ]).filter((line) => line !== ""),
  ]);
  return [...new Set(all.map(canonicalPath))].filter(
    (folder) =>
      home !== folder &&
      !home.startsWith(folder.endsWith(sep) ? folder : folder + sep),
  );
}

/** The outermost `node_modules` the runtime's own adapter is in: it may be in a hidden checkout. */
function ownPackages(): string {
  const entry = claudeAdapterEntry();
  const at = entry.indexOf(`${sep}node_modules${sep}`);
  return entry.slice(0, at + `${sep}node_modules`.length);
}

interface TrialPlaces {
  /** `$OFS_HOME`. */
  home: string;
  /** The folder of the factory's benchmark trials. */
  trials: string;
  /** Folders that hold the exam or a later history. */
  secret: readonly string[];
  /** The environment the agents get, less what an adapter's own adds. */
  env: NodeJS.ProcessEnv;
}

/** Whether a trial's agents are confined on this machine. */
export function trialIsolation(env: NodeJS.ProcessEnv): TrialIsolation {
  const why = sandboxProblem(env);
  return why === undefined ? { kind: "sandbox" } : { kind: "policy", why };
}

/** Starts an agent of a trial where it finds its own copy and scratch folder and none of the rest. */
export function trialLaunch(places: TrialPlaces): AdapterLaunch {
  return (start) => {
    const copy = trialCopyOf(canonicalPath(places.trials), start.cwd);
    const own = ownConversations(start, dirname(copy), places.env);
    const work = [copy, ...own.work];
    if (start.scratch !== undefined) work.push(start.scratch);
    const launched = confined(own.start, {
      hide: [places.home, ...places.secret, ...own.hide],
      work,
      read: [ownPackages(), process.execPath],
    });
    return launched ?? start;
  };
}
