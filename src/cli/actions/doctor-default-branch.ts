/**
 * What `ofs doctor` says about the checks (CI) of each registered factory's default branch: the
 * latest completed checks of the branch's head as the forge has them now, read with one `gh api`
 * call per repository. It looks and nothing more: a red branch or a forge that does not answer is
 * a warning, a machine without a signed-in `gh` is "not checked", and no task ever waits for it
 * (decision D-default-branch-1).
 */
import { z } from "zod";
import { checkGhSignIn, deliveryRemote } from "../../deliver/doctor.js";
import {
  PROGRAM_TIMEOUT_MS,
  programPath,
  runProgram,
  tail,
  TOOL_ENV,
} from "../../deliver/programs.js";
import { buildCommandEnv } from "../../exec/command-env.js";
import { plain } from "../../plugins/errors.js";
import { describeRemote, type RemoteRepo } from "../../registry/remote.js";
import { durationText } from "./show-times.js";

interface Check {
  /** This module adds no `fail`; the doctor's list it adds to may hold one. */
  status: "ok" | "warn" | "fail";
  check: string;
  detail: string;
}

/** The results that count as failed: the ones a landing counts (`factory/land/queue.mjs`). */
const FAILED = new Set([
  "ACTION_REQUIRED",
  "CANCELLED",
  "ERROR",
  "FAILURE",
  "STARTUP_FAILURE",
  "TIMED_OUT",
]);

/** The states of a commit status that has no result yet. */
const RUNNING = new Set(["EXPECTED", "PENDING"]);

/** Characters of the forge's own error a line keeps. */
const MAX_ERROR = 240;

const QUERY =
  "query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { " +
  "defaultBranchRef { name target { oid ... on Commit { statusCheckRollup { state " +
  "contexts(first: 100) { pageInfo { hasNextPage } nodes { __typename " +
  "... on CheckRun { name conclusion completedAt checkSuite { workflowRun { event workflow { name } } } } " +
  "... on StatusContext { context state createdAt } } } } } } } } }";

/** A check run (`name`, `conclusion`) or a commit status (`context`, `state`). */
const nodeSchema = z.object({
  name: z.string().optional(),
  conclusion: z.string().nullish(),
  completedAt: z.string().nullish(),
  checkSuite: z
    .object({
      workflowRun: z
        .object({ event: z.string(), workflow: z.object({ name: z.string() }) })
        .nullish(),
    })
    .nullish(),
  context: z.string().optional(),
  state: z.string().optional(),
  createdAt: z.string().nullish(),
});

const answerSchema = z.object({
  data: z.object({
    repository: z.object({
      defaultBranchRef: z
        .object({
          name: z.string(),
          target: z.object({
            oid: z.string(),
            statusCheckRollup: z
              .object({
                state: z.string(),
                contexts: z.object({
                  pageInfo: z.object({ hasNextPage: z.boolean() }),
                  nodes: z.array(nodeSchema),
                }),
              })
              .nullish(),
          }),
        })
        .nullable(),
    }),
  }),
});

type Branch = NonNullable<
  z.output<typeof answerSchema>["data"]["repository"]["defaultBranchRef"]
>;

/** One check that has a result, and when it got it. */
interface Completed {
  name: string;
  result: string;
  at: string;
}

function line(status: "ok" | "warn", detail: string): Check {
  return { status, check: "default branch checks", detail };
}

function notChecked(why: string): Check {
  return line("ok", `not checked: ${why}`);
}

/**
 * Whether a run of a pull request reported it, which says nothing of the branch: a direct landing
 * starts one on the commit it lands (docs/delivery.md, "Landing on the factory's own check").
 */
const isOfPull = (node: z.output<typeof nodeSchema>): boolean =>
  node.checkSuite?.workflowRun?.event === "pull_request";

/**
 * The latest result of each check. A check that ran again may be listed once per run, and two
 * workflows may each have a job of one name, so the workflow and its event tell those apart.
 */
function latestCompleted(
  nodes: readonly z.output<typeof nodeSchema>[],
): Completed[] {
  const latest = new Map<string, Completed>();
  for (const node of nodes) {
    const result = node.conclusion ?? node.state;
    if (result === undefined || RUNNING.has(result)) continue;
    const name = node.name ?? node.context ?? "a check without a name";
    const run = node.checkSuite?.workflowRun;
    const key = JSON.stringify([name, run?.workflow.name, run?.event]);
    const at = node.completedAt ?? node.createdAt ?? "";
    const before = latest.get(key);
    if (before === undefined || at >= before.at)
      latest.set(key, { name, result, at });
  }
  return [...latest.values()];
}

/** A failed check as the line names it, with how long ago it ended when the forge says when. */
function failedText(check: Completed): string {
  const ended = Date.parse(check.at);
  if (Number.isNaN(ended)) return plain(check.name);
  return `${plain(check.name)} (${durationText(Math.max(0, Date.now() - ended))} ago)`;
}

function count(checks: number): string {
  return `${checks} check${checks === 1 ? "" : "s"}`;
}

/** What the forge's answer means for one default branch. */
function judge(repository: string, branch: Branch): Check {
  const { oid, statusCheckRollup: rollup } = branch.target;
  const where = `${repository} ${plain(branch.name)} at ${plain(oid.slice(0, 7))}`;
  const completed = latestCompleted(
    (rollup?.contexts.nodes ?? []).filter((node) => !isOfPull(node)),
  );
  const failed = completed.filter((c) => FAILED.has(c.result));
  if (failed.length > 0)
    return line(
      "warn",
      `${where}: ${count(failed.length)} failed: ${failed.map(failedText).join(", ")}`,
    );
  // The forge's own verdict is asked only about a list that was cut off, for the checks after it.
  // Of a whole list it says nothing more, and it may count a run that a later one replaced.
  if (rollup?.contexts.pageInfo.hasNextPage && FAILED.has(rollup.state))
    return line(
      "warn",
      `${where}: the forge calls it failed; only the first 100 checks were read, and no latest run among them failed`,
    );
  if (completed.length === 0)
    return line("ok", `${where}: no check has completed`);
  return line(
    "ok",
    `${where}: ${count(completed.length)} completed, none failed`,
  );
}

/** Asks the forge for one repository's default branch. What goes wrong is a warning. */
async function read(
  gh: string,
  remote: RemoteRepo,
  at: { env: NodeJS.ProcessEnv; cwd: string },
): Promise<Check> {
  const repository = describeRemote(remote);
  const unread = (why: string) =>
    line(
      "warn",
      `${repository}: could not be read: ${plain(why).slice(0, MAX_ERROR)}`,
    );
  const result = await runProgram(
    gh,
    [
      "api",
      "graphql",
      "-f",
      `query=${QUERY}`,
      "--hostname",
      remote.host,
      "-f",
      `owner=${remote.owner}`,
      "-f",
      `name=${remote.name}`,
    ],
    { ...at, timeoutMs: PROGRAM_TIMEOUT_MS },
  );
  if (result.code === null) return unread("gh did not run to its end");
  if (result.code !== 0)
    return unread(tail(result.stderr) || `gh exit code ${result.code}`);
  let branch: Branch | null;
  try {
    branch = answerSchema.parse(JSON.parse(result.stdout)).data.repository
      .defaultBranchRef;
  } catch {
    return unread("gh answered with something other than the branch's checks");
  }
  if (branch === null)
    return notChecked(`${repository} has no default branch yet`);
  return judge(repository, branch);
}

/**
 * One line per repository the given checkouts belong to, or one that says why nothing was
 * checked. The repository is that of the remote a delivery would push to.
 */
async function defaultBranchChecks(
  checkouts: ReadonlySet<string>,
  at: { env: NodeJS.ProcessEnv; cwd: string },
): Promise<Check[]> {
  const remotes = new Map<string, RemoteRepo>();
  for (const checkout of checkouts) {
    const remote = await deliveryRemote(checkout);
    if (remote !== undefined) remotes.set(describeRemote(remote), remote);
  }
  if (remotes.size === 0)
    return [
      notChecked(
        "no registered factory that loads here has a checkout whose remote is on a forge",
      ),
    ];
  const gh = programPath("gh", at.env);
  if (gh === undefined)
    return [
      notChecked(
        "the GitHub CLI (gh) is not on the PATH of the commands the runtime runs",
      ),
    ];
  const checks: Check[] = [];
  for (const [repository, remote] of remotes) {
    const signIn = await checkGhSignIn(at.env, remote.host, at.cwd);
    checks.push(
      signIn.status === "ok"
        ? await read(gh, remote, at)
        : notChecked(
            `${repository}: gh auth status failed for ${remote.host}: gh is not signed in there, or the host did not answer`,
          ),
    );
  }
  return checks;
}

/**
 * Adds those lines to the doctor's checks. `gh` gets the cleaned environment of the commands the
 * runtime runs (`pass`: the names `commands.env.pass` adds). The doctor loads this module only
 * when it may ask the forge: not with `--offline`, and not for the control room's read without a
 * probe.
 */
export async function addTo(
  checks: Check[],
  checkouts: ReadonlySet<string>,
  at: { env: NodeJS.ProcessEnv; cwd: string; pass: readonly string[] },
): Promise<void> {
  const env = {
    ...buildCommandEnv({ parent: at.env, pass: at.pass }),
    ...TOOL_ENV,
  };
  checks.push(...(await defaultBranchChecks(checkouts, { env, cwd: at.cwd })));
}
