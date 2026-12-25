/**
 * Which errors of `git` and `gh` a new try cannot change (docs/delivery.md, "What is tried
 * again"). Such an error stops the task at once; every other one is tried again within
 * `x-ofs.maxAttempts`, also one that neither list here knows: to stop a delivery that would have
 * worked costs a person's time, and to try one again that cannot work costs a turn.
 */
import type { ProgramResult } from "./programs.js";
import type { DeliverCause } from "./types.js";

/**
 * Errors that pass. Looked for first: GitHub answers a rate limit with a 403, and a branch it does
 * not see yet with "Head sha can't be blank" beside "No commits between". A time-out is not the
 * word in a branch's name, which goes on with a hyphen.
 */
const PASSES =
  /rate limit|HTTP (?:5\d\d|429|408)|returned error: (?:5\d\d|429|408)|internal server error|bad gateway|service unavailable|gateway time-?out|(?:timed[ -]?out|time ?out)(?!-)|head sha can't be blank|could not resolve host|no such host|error connecting|connection (?:reset|refused|closed)|network is (?:unreachable|down)|temporary failure|unexpected EOF/i;

const NEWER_GH =
  "this gh is too old for the forge, or does not know what it was asked: install a newer one from cli.github.com, and ofs doctor says whether it can read a pull request";
const RIGHTS =
  "the forge refuses this sign-in: give it the right to push and to open and edit pull requests, or sign in as somebody who has it";
const RULES =
  "a rule of the remote refuses it: change the rule, or the work so that it follows it";
const READ_IT = "mend what the message says";

/** Errors that stay, each with what a person does about it. */
const LASTS: readonly (readonly [RegExp, string])[] = [
  [
    /is being deprecated|unknown (?:flag|shorthand flag|command|json field)|accepts .* arg\(s\)|invalid argument "/i,
    NEWER_GH,
  ],
  [
    /protected branch|hook declined|push declined|refusing to allow|\bGH\d{3}:/i,
    RULES,
  ],
  [
    /not accessible by|does not have (?:the correct )?permission|must have (?:push|admin|write) access|must be a collaborator|permission (?:to \S+ )?denied|access to repository not granted|HTTP 403|returned error: 403/i,
    RIGHTS,
  ],
  [
    /not logged in|gh auth login|bad credentials|authentication failed|could not read (?:username|password)|HTTP 401|returned error: 401/i,
    "sign in again on this machine",
  ],
  [
    /HTTP 404|returned error: 404|could not resolve to a repository|repository not found|none of the git remotes|no git remotes|not a git repository|does not appear to be a git repository/i,
    "check that the remote of the task's checkout is a repository this sign-in can reach",
  ],
  [/HTTP 4(?:00|10|22)|no commits between|archived so/i, READ_IT],
];

/** Causes that are the same at every try, whatever a program said. */
const LASTING_CAUSES: ReadonlySet<DeliverCause> = new Set([
  "git-missing",
  "gh-missing",
  "no-worktree",
  "no-remote",
  "no-base",
  "remote-moved",
  "unknown-identity",
]);

export function causeLasts(cause: DeliverCause): boolean {
  return LASTING_CAUSES.has(cause);
}

/**
 * What a person does about the error of a failed command when a new try cannot change it;
 * undefined for one that is tried again. A program that was killed or did not start says nothing
 * of its own: its text is the command line, with the title an agent wrote.
 */
export function lastingFix(result: ProgramResult): string | undefined {
  if (result.code === null) return undefined;
  const output = `${result.stdout}\n${result.stderr}`;
  if (PASSES.test(output)) return undefined;
  return LASTS.find(([pattern]) => pattern.test(output))?.[1];
}
