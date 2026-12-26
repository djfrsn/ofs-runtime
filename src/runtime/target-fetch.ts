/**
 * Fetching the target branches that failed tasks may have reached (`found-work.ts`; docs/cli.md,
 * "Resolved by the runtime"; 703). A fetch runs beside the runner's loop, at most one
 * of these at a time in a repository. One that fails is said once for each cause and tried again
 * at the next interval.
 */
import type { SafeGit } from "../deliver/sync-git.js";
import { trackingFetch } from "../registry/factory-source.js";
import { repositoryAt } from "../registry/git-files.js";
import { telemetry } from "../telemetry/telemetry.js";

/** The remote whose branches are the targets, as a task branch is cut from its default branch. */
export const REMOTE = "origin";

/** How long one git command of a fetch may take before it is stopped. */
export const FETCH_TIMEOUT_MS = 60_000;

/**
 * What a fetch adds to git's environment. Nobody is there to answer, so neither ssh nor a
 * credential helper may ask, on the terminal or in a window; `LC_ALL` keeps git's words the ones
 * `causeOf` reads. `GIT_PROTOCOL_FROM_USER` keeps git to its own transports (`fetchGitIn`).
 */
export const FETCH_ENV: NodeJS.ProcessEnv = {
  LC_ALL: "C",
  GIT_PROTOCOL_FROM_USER: "0",
  SSH_ASKPASS: "false",
  SSH_ASKPASS_REQUIRE: "force",
  GCM_INTERACTIVE: "never",
};

/** A target branch, in the repository `dir` is in. */
interface Wanted {
  dir: string;
  branch: string;
}

/** How to fetch at one look. */
interface FetchPlan {
  /** The least time between the starts of two fetches of one branch. */
  everyMs: number;
  /** Does not wait for the interval. */
  atOnce?: boolean;
  now: number;
  gitIn: (dir: string) => Promise<SafeGit>;
  /** Called when a fetch has ended. */
  ended: () => void;
}

/** git's words for why a fetch failed, and what is said of it. */
const CAUSES: readonly (readonly [RegExp, string])[] = [
  [/couldn't find remote ref/i, "the remote has no such branch"],
  [
    /transport '.*' not allowed/i,
    "the remote's address uses a transport that is not allowed",
  ],
  [
    /permission denied|authentication failed|could not read (?:username|password)|host key|returned error: 40[13]/i,
    "the remote did not accept the sign-in",
  ],
  [
    /could not resolve|unable to access|could not connect|connection|timed out|network is/i,
    "the remote cannot be reached",
  ],
  [
    /does not appear to be a git repository|repository .*not found/i,
    "there is no such remote, or no repository at its address",
  ],
];

/**
 * Why a fetch failed. Not in git's own words: they can quote the remote's address, and an address
 * can carry a credential (docs/delivery.md).
 */
function causeOf(code: number | null, stderr: string): string {
  if (code === null)
    return `git could not be started or did not end in ${FETCH_TIMEOUT_MS / 1000} seconds`;
  const known = CAUSES.find(([words]) => words.test(stderr));
  return known?.[1] ?? `git exited with ${code}`;
}

/** Fetches one branch; why it failed, when it did. Never throws. */
async function fetchTarget(
  { dir, branch }: Wanted,
  gitIn: FetchPlan["gitIn"],
): Promise<string | undefined> {
  try {
    const safe = await gitIn(dir);
    if ("refused" in safe) return safe.refused;
    const done = await telemetry.span(
      "git.fetch",
      { feature: "scheduling" },
      () => safe.git(trackingFetch(REMOTE, branch)),
    );
    return done.code === 0 ? undefined : causeOf(done.code, done.stderr);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export class TargetFetch {
  private readonly log: (line: string) => void;
  /** The runner's stop. */
  private readonly stop: AbortSignal;
  /** When a branch was last fetched, by the folder it was wanted in and by its repository. */
  private readonly last = new Map<string, number>();
  /** The fetch that runs in each repository, by the git directory its worktrees share. */
  private readonly running = new Map<string, Promise<void>>();
  /** What was said of each branch since a fetch of it succeeded, so it is said once. */
  private readonly said = new Map<string, Set<string>>();

  constructor(log: (line: string) => void, stop: AbortSignal) {
    this.log = log;
    this.stop = stop;
  }

  /** Fetches still running. */
  get busy(): number {
    return this.running.size;
  }

  async settle(): Promise<void> {
    await Promise.allSettled(this.running.values());
  }

  /** Starts a fetch of `wanted`, unless its interval has not passed or its repository has one. */
  look(wanted: Wanted, plan: FetchPlan): void {
    const { dir, branch } = wanted;
    const here = `${dir}\0${branch}`;
    if (this.waits(here, plan)) return;
    const repo = repositoryAt(dir);
    // The refs of a repository `git-files.ts` does not read are not looked at either.
    if (repo === undefined || repo === "none") return;
    if (this.running.has(repo.commonDir)) return;
    // Every worktree of a repository has the same remote-tracking branches.
    const key = `${repo.commonDir}\0${branch}`;
    if (this.waits(key, plan)) {
      this.last.set(here, this.last.get(key) ?? plan.now);
      return;
    }
    this.last.set(here, plan.now);
    this.last.set(key, plan.now);
    const run = fetchTarget(wanted, plan.gitIn).then((cause) => {
      this.running.delete(repo.commonDir);
      this.report(wanted, { key, cause, everyMs: plan.everyMs });
      plan.ended();
    });
    this.running.set(repo.commonDir, run);
  }

  private waits(key: string, { now, everyMs, atOnce }: FetchPlan): boolean {
    if (atOnce === true) return false;
    const last = this.last.get(key);
    return last !== undefined && now - last < everyMs;
  }

  /** Says a cause once until a fetch of the branch succeeds; one the runner's stop ended is none. */
  private report(
    { dir, branch }: Wanted,
    result: { key: string; cause: string | undefined; everyMs: number },
  ): void {
    const { key, cause, everyMs } = result;
    if (this.stop.aborted) return;
    if (cause === undefined) {
      this.said.delete(key);
      return;
    }
    const said = this.said.get(key) ?? new Set();
    this.said.set(key, said);
    if (said.has(cause)) return;
    said.add(cause);
    this.log(
      `${branch} of ${dir} not fetched from ${REMOTE}: ${cause}; tried again every ${everyMs / 60_000} min (resolve.fetchMinutes)`,
    );
  }
}
