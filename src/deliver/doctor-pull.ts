/**
 * `ofs doctor`'s trial of `gh` on a pull request. A `gh` that is signed in can still be too old for
 * a delivery: GitHub took classic projects away, and until 2.73.0 `gh pr edit`, and `gh pr view`
 * without `--json`, asked for them and failed. A delivery meets that at its end, with the change
 * made and reviewed (D-doctor-gaps-1).
 *
 * So one pull request of the factory's own repository, whichever is newest, is looked at the way
 * `gh pr edit` looks one up. Nothing is changed, and nothing of the pull request is printed.
 */
import { describeRemote, type RemoteRepo } from "../registry/remote.js";
import type { DeliveryCheck } from "./doctor.js";
import {
  PROGRAM_TIMEOUT_MS,
  runProgram,
  tail,
  TOOL_ENV,
  type ProgramResult,
} from "./programs.js";

/** The first `gh` whose `pr view` and `pr edit` leave classic projects out where they are gone. */
const OLDEST = { major: 2, minor: 73 };
const OLDEST_TEXT = "2.73.0";
/** Where that is known from: "Feature detect v1 projects on pr view" and "on pr edit". */
const KNOWN_FROM = "github.com/cli/cli/releases/tag/v2.73.0";

/** The host that is known to have no classic projects; a forge of one's own may still have them. */
const WITHOUT_CLASSIC_PROJECTS = "github.com";

/** Characters of the error of `gh` a line keeps. */
const MAX_ERROR = 240;

const AT_DELIVERY = "a task would fail at its delivery";
const NEWER = `install it from cli.github.com, ${OLDEST_TEXT} or later (the package of a distribution is often older)`;

interface PullTrial {
  gh: string;
  env: NodeJS.ProcessEnv;
  cwd: string;
  /** The repository a delivery would push to; undefined when no checkout has a remote on a forge. */
  remote: RemoteRepo | undefined;
  /** A delivery of the factory runs `gh` with this machine's own sign-in, the one tried here. */
  ownSignIn: boolean;
}

/** What the trial found: the status, and what the line says after the sign-in. */
type Found = Pick<DeliveryCheck, "status" | "detail">;

/** The error of `gh`, short enough for a line. Its standard output may hold a pull request's text. */
function errorOf(result: ProgramResult): string {
  const text = tail(result.stderr) || `exit code ${String(result.code)}`;
  return text.length > MAX_ERROR ? `${text.slice(0, MAX_ERROR)}…` : text;
}

/** The number of the pull request `gh pr list --json number` answered, if it has one. */
function firstNumber(stdout: string): number | undefined {
  const digits = /"number"\s*:\s*(\d+)/.exec(stdout)?.[1];
  return digits === undefined ? undefined : Number(digits);
}

/** Without a pull request that can be looked at, only the version of `gh` can tell. */
async function byVersion(
  run: (args: readonly string[]) => Promise<ProgramResult>,
  remote: RemoteRepo,
  why: string,
): Promise<Found> {
  const untried = `not tried on a pull request: ${why}`;
  if (remote.host !== WITHOUT_CLASSIC_PROJECTS)
    return { status: "ok", detail: untried };
  const { stdout } = await run(["version"]);
  const version = /^gh version ((\d+)\.(\d+)\S*)/.exec(stdout);
  if (version === null)
    return {
      status: "ok",
      detail: `${untried}, and its version could not be read`,
    };
  const [, text, major, minor] = version;
  const isOld =
    Number(major) < OLDEST.major ||
    (Number(major) === OLDEST.major && Number(minor) < OLDEST.minor);
  return isOld
    ? {
        status: "fail",
        detail: `gh ${text} is older than ${OLDEST_TEXT}, the first that can edit a pull request on ${remote.host} (${KNOWN_FROM}), so ${AT_DELIVERY}; ${NEWER}`,
      }
    : {
        status: "ok",
        detail: `${untried}; gh ${text} is not older than ${OLDEST_TEXT}, the first that can edit one on ${remote.host}`,
      };
}

/** Looks at one pull request of the repository a delivery would push to. */
export async function tryPullRequest(ask: PullTrial): Promise<Found> {
  const { gh, cwd, remote } = ask;
  if (remote === undefined)
    return {
      status: "ok",
      detail:
        "not tried on a pull request: no checkout of its repositories has a remote on a forge",
    };
  const env = { ...ask.env, ...TOOL_ENV };
  const run = (args: readonly string[]) =>
    runProgram(gh, args, { cwd, env, timeoutMs: PROGRAM_TIMEOUT_MS });
  const repository = describeRemote(remote);
  const at = ["--repo", repository];
  const list = await run([
    "pr",
    "list",
    ...at,
    "--state",
    "all",
    "--limit",
    "1",
    "--json",
    "number",
  ]);
  if (list.code !== 0) {
    if (!ask.ownSignIn)
      return byVersion(
        run,
        remote,
        `this sign-in cannot list those of ${repository}, and a delivery acts as another identity`,
      );
    return {
      status: "fail",
      detail: `gh pr list failed for ${repository}: ${errorOf(list)}; a delivery asks the same, so ${AT_DELIVERY}; run: gh auth login --hostname ${remote.host}, as somebody who can read the repository, or install a newer gh from cli.github.com`,
    };
  }
  const number = firstNumber(list.stdout);
  if (number === undefined)
    return byVersion(run, remote, `${repository} has none yet`);
  // Without `--json`: a named list of fields leaves out the ones an old `gh` fails on.
  const view = await run(["pr", "view", String(number), ...at]);
  if (view.code === 0)
    return {
      status: "ok",
      detail: `it can read a pull request (#${number} of ${repository})`,
    };
  // A token with few permissions may not see all that this shows, such as the checks. A delivery
  // does not read those, so the refusal says nothing about it.
  if (/not accessible by/i.test(view.stderr))
    return byVersion(
      run,
      remote,
      `this sign-in may not read all of #${number} of ${repository}`,
    );
  return {
    status: "fail",
    detail: `gh pr view ${number} failed for ${repository}: ${errorOf(view)}; gh pr edit looks a pull request up the same way, so ${AT_DELIVERY}; ${NEWER}`,
  };
}
