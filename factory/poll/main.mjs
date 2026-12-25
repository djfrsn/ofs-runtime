// Says which commit made the target branch red, when a check its rules require has failed there,
// as a poll trigger's command does (docs/execution.md, "Poll triggers"; docs/delivery.md, "When
// the target branch is red"). It prints one JSON object, or nothing.
//
// It goes back from the newest commit along the first parents, at most LOOK_BACK commits. The
// first one with a required check that has failed, or with all of them passed, decides:
//
// - one failed, whatever else of its run still goes: one item, about the commit the red began with
//   (`redCommit`). Its key is that commit and the check, and one key starts one task, ever, so the
//   commits that landed on a red target before anybody could know start none of their own. With
//   several failed checks it is the one that ended first, so one that fails later does not change
//   the key, and the request names the others. A rerun can change which one that is, and then the
//   commit gets a second key;
// - they passed: nothing;
// - no commit within the bound has ended checks: nothing, with a sentence on standard error;
// - no forge to ask (`gh` is not installed or not signed in): nothing, with a sentence on
//   standard error. A factory without a forge has nothing to watch;
// - a forge that was asked and did not answer: exit code 1, so the poll is logged as failed and
//   tried again at its next due time.
//
// Of the workflow runs on a commit it counts those that a push started: a pull request's run on the
// same commit, which a direct landing starts, says nothing about the target.
//
// "Required" is what the rules of the branch on the forge name (its rulesets). It reads the forge
// and changes nothing there.
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { answer, ask, isFailed, runsPath } from "../land/queue.mjs";

export const HOST = "github.com";
export const REPOSITORY = "gigabrain-os/ofs-runtime";
const BRANCH = "main";
/** Longest key the runtime takes, in characters. */
const KEY_LIMIT = 256;
const PASSED = new Set(["SUCCESS", "NEUTRAL"]);

/** How many commits back the watch looks. */
const LOOK_BACK = 30;

/** Asks for `what` of the commit at `$at`, a ref or a commit id. */
const ofCommit = (what) =>
  "query($owner: String!, $name: String!, $at: String!) { repository(owner: $owner, name: $name) " +
  `{ object(expression: $at) { ... on Commit { ${what} } } } }`;
const WITH_CHECKS =
  "oid messageHeadline statusCheckRollup { " +
  "contexts(first: 100) { nodes { __typename ... on CheckRun { name status conclusion startedAt " +
  "completedAt detailsUrl checkSuite { status workflowRun { databaseId event } } } " +
  "... on StatusContext { context state targetUrl createdAt } } } }";

/** Reads one commit and every check that reported on it. */
export const COMMIT = ofCommit(WITH_CHECKS);
/** Reads the same of the commit and of those before it, newest first. */
export const LINE = ofCommit(
  `history(first: ${LOOK_BACK}) { nodes { committedDate parents(first: 1) { nodes { oid } } ${WITH_CHECKS} } }`,
);

/** Where the forge lists the rules in force for a branch. */
export const rulesPath = (branch) =>
  `repos/${REPOSITORY}/rules/branches/${encodeURIComponent(branch)}`;

/** The names of the checks the rules of `branch` require. */
export function requiredChecks(branch) {
  const names = answer(HOST, [rulesPath(branch)], "")
    .filter((rule) => rule.type === "required_status_checks")
    .flatMap((rule) => rule.parameters?.required_status_checks ?? [])
    .map((check) => check.context);
  return [...new Set(names)].toSorted();
}

/** The commit at `at` with its checks, as the forge has them. */
export function readCommit(at) {
  const [owner, name] = REPOSITORY.split("/");
  const commit = ask(HOST, COMMIT, { owner, name, at }, "")?.repository?.object;
  if (!commit?.oid) throw new Error(`the forge has no commit at ${at} in ${REPOSITORY}`);
  return commit;
}

/**
 * A commit with the checks that a push started, and those of outside systems. The same commit can
 * have a pull request's runs as well: a direct landing puts the pull request's branch at it, and
 * one of them that fails or is cancelled would read as a red target.
 */
function ofPush(commit) {
  const { statusCheckRollup: rollup } = commit;
  if (!rollup) return commit;
  const nodes = (rollup.contexts?.nodes ?? []).filter(
    (node) => (node.checkSuite?.workflowRun?.event ?? "push") === "push",
  );
  return { ...commit, statusCheckRollup: { ...rollup, contexts: { ...rollup.contexts, nodes } } };
}

/** A commit of the target branch, with the checks that say how the target stands. */
export const readLanded = (at) => ofPush(readCommit(at));

/** The commit at `at` and its first parents, newest first, as far as one answer holds them. */
function readLine(at) {
  const [owner, name] = REPOSITORY.split("/");
  const object = ask(HOST, LINE, { owner, name, at }, "")?.repository?.object;
  const known = new Map((object?.history?.nodes ?? []).map((commit) => [commit.oid, commit]));
  const line = [];
  let [next] = known.values();
  if (next === undefined) throw new Error(`the forge has no commit at ${at} in ${REPOSITORY}`);
  while (next !== undefined) {
    line.push(ofPush(next));
    next = known.get(next.parents?.nodes?.[0]?.oid);
  }
  return line;
}

/** One reported check in one shape: a check run, or a status of an outside system. */
function reported(node) {
  if (node.__typename === "StatusContext")
    return {
      name: node.context,
      over: !["PENDING", "EXPECTED"].includes(node.state),
      ended: !["PENDING", "EXPECTED"].includes(node.state),
      how: node.state,
      url: node.targetUrl ?? "",
      started: "",
      completed: node.createdAt,
    };
  return {
    name: node.name,
    over: node.status === "COMPLETED",
    // The run of a failed check has to end before its jobs can be run again.
    ended:
      node.status === "COMPLETED" &&
      (!isFailed(node.conclusion) || (node.checkSuite?.status ?? "COMPLETED") === "COMPLETED"),
    how: node.conclusion,
    url: node.detailsUrl ?? "",
    run: node.checkSuite?.workflowRun?.databaseId,
    // One that has not started is newer than any that has.
    started: node.startedAt ?? "9999",
    completed: node.completedAt,
  };
}

const endOf = (check) => Date.parse(check.completed) || 0;

/**
 * The required checks that reported on a commit, by name. One that ran again in the same workflow
 * run counts by its newest report.
 */
function newestOf(commit, required) {
  const newest = new Map();
  for (const check of (commit.statusCheckRollup?.contexts?.nodes ?? []).map(reported)) {
    if (!required.includes(check.name)) continue;
    const key = `${check.name}\n${check.run ?? ""}`;
    const known = newest.get(key);
    if (known === undefined || check.started >= known.started) newest.set(key, check);
  }
  return [...newest.values()].toSorted((a, b) => (a.name < b.name ? -1 : 1));
}

/**
 * How the required checks of a commit stand: `failed` (with the failed ones by name), `pending`,
 * `green`, or `none` when one of them never reported or was only skipped. A failed check whose
 * run still goes is `pending`: the forge does not run it again yet. `runs` are the workflow runs
 * behind them, and `ended` is when the last of the ended ones did.
 */
export function standing(commit, required) {
  const checks = newestOf(commit, required);
  const failed = checks.filter((check) => check.ended && isFailed(check.how));
  const runs = [...new Set(checks.map((check) => check.run).filter(Boolean))];
  const passed = (name) => checks.some((check) => check.name === name && PASSED.has(check.how));
  let state = "none";
  if (checks.some((check) => !check.ended)) state = "pending";
  else if (failed.length > 0) state = "failed";
  else if (required.length > 0 && required.every(passed)) state = "green";
  const ended = checks.toSorted((a, b) => endOf(b) - endOf(a))[0]?.completed;
  return { state, failed, runs, ended };
}

/** The required checks of a commit that have failed, whatever else still goes, by when they ended. */
export const redChecks = (commit, required) =>
  newestOf(commit, required)
    .filter((check) => check.over && isFailed(check.how))
    .toSorted((a, b) => endOf(a) - endOf(b));

/**
 * What a person calls the task: `X-heal-test-windows`. Two tasks may have the same ticket: the
 * commit is in the request. A character that a ticket key may not have becomes a dash.
 */
const ticketOf = (check) =>
  `X-heal-${check.replace(/[^A-Za-z0-9_.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "main"}`;

/** The required checks that failed on a commit, by name, also while others or their run go on. */
export const failing = (commit, required) =>
  new Set(
    (commit.statusCheckRollup?.contexts?.nodes ?? [])
      .map(reported)
      .filter((check) => required.includes(check.name) && isFailed(check.how))
      .map((check) => check.name),
  );

/**
 * Whether a run behind the failed checks of a commit goes on in a second attempt, for its mend
 * task: a failure shown then can be the first attempt's, so nothing is said before it ends. A
 * forge that does not answer this one counts as no: a task too many finds nothing left to do.
 */
function runsAgain(commit, required) {
  const behind = new Set(redChecks(commit, required).map((check) => check.run));
  try {
    const { workflow_runs: runs } = answer(HOST, [runsPath(REPOSITORY, commit.oid)], "");
    return runs.some(
      (run) => behind.has(run.id) && run.run_attempt > 1 && run.status !== "completed",
    );
  } catch {
    return false;
  }
}

/** The items for the target's newest commit: one when it is red, else none. */
export function itemsOf(line, required, branch = BRANCH) {
  const commit = redCommit(line, required);
  if (commit === undefined) return [];
  if (unended(commit, required) && runsAgain(commit, required)) return [];
  const failed = redChecks(commit, required);
  const [first] = failed;
  const others = [...new Set(failed.map((check) => check.name))].filter(
    (name) => name !== first.name,
  );
  const also = others.length > 0 ? ` (failed as well: ${others.join(", ")})` : "";
  return [
    {
      key: `${commit.oid}:${first.name}`.slice(0, KEY_LIMIT),
      ticket: ticketOf(first.name),
      request: [
        `The required check \`${first.name}\` failed on ${branch}${also}.`,
        `Commit: ${commit.oid}, "${commit.messageHeadline ?? ""}"`,
        `The run: ${first.url || "the forge gave no address"}`,
        "The stage `mend` runs the check again, looks for the commit that broke it and says in its outputs (`facts`) what it found. When this task reaches `implement`, first do what `start` in those outputs says, if it is there. Then fix what that commit broke and keep what it was for; change nothing else.",
      ].join("\n\n"),
      criteria: [
        `Given ${branch} with this change, when the check \`${first.name}\` runs, then it passes.`,
        "Given the commit that broke the check, then this change either keeps what that commit was for, or is a revert of it and nothing else.",
      ],
    },
  ];
}

/**
 * Whether a required check of the commit has yet to end. One that waits for other jobs is not
 * reported before they end, so while any check of the commit runs, a missing one may still come.
 */
export function unended(commit, required) {
  const { state } = standing(commit, required);
  if (state !== "none") return state === "pending";
  return (commit.statusCheckRollup?.contexts?.nodes ?? []).some(
    (node) =>
      node.__typename === "CheckRun" &&
      (node.status !== "COMPLETED" || (node.checkSuite?.status ?? "COMPLETED") !== "COMPLETED"),
  );
}

/** When the last of the required checks of a red commit ended: not yet, while one still goes. */
const redSince = (commit, required) =>
  unended(commit, required) ? Infinity : Date.parse(standing(commit, required).ended) || 0;

/** How a commit counts for the watch: one failed check makes it red, whatever else still goes. */
function stateOf(commit, required) {
  if (redChecks(commit, required).length > 0) return "failed";
  return unended(commit, required) ? "pending" : standing(commit, required).state;
}

/**
 * The commit the target is red for, from its line of commits, newest first; undefined when it is
 * not red or that cannot be said yet.
 *
 * The red stretch is every commit after the last green one, up to the newest that is red or has
 * its checks ended. It is named by its first red commit, so what landed on top before the red was known has
 * no item of its own. A commit made after the named one's checks had ended is another matter: it
 * is the fix that did not mend everything, or a landing after the mending was given up. When it is
 * red the stretch is named by it from there on, or nothing would ever be started for what is left.
 */
function redCommit(line, required) {
  const seen = line.map((commit) => ({
    commit,
    state: stateOf(commit, required),
  }));
  const newest = seen.findIndex(({ state }) => state === "failed" || state === "green");
  if (newest === -1) {
    process.stderr.write(
      `main: no required check has ended on the newest ${line.length} commits; nothing can be said yet\n`,
    );
    return undefined;
  }
  const upTo = seen.slice(newest);
  const green = upTo.findIndex(({ state }) => state === "green");
  const stretch = green === -1 ? upTo : upTo.slice(0, green);
  // One that still runs, or runs again for its mend task, can move where the stretch begins.
  if (stretch.some(({ state }) => state === "pending")) return undefined;
  let named;
  for (const { commit, state } of stretch.toReversed())
    if (
      state === "failed" &&
      (named === undefined || Date.parse(commit.committedDate) > redSince(named, required))
    )
      named = commit;
  return named;
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  try {
    const required = requiredChecks(BRANCH);
    if (required.length === 0)
      process.stderr.write(`main: the rules of ${BRANCH} require no check; nothing to watch\n`);
    else
      for (const item of itemsOf(readLine(`refs/heads/${BRANCH}`), required))
        process.stdout.write(`${JSON.stringify(item)}\n`);
  } catch (error) {
    process.stderr.write(`main: ${error.message}\n`);
    // `fatal`: there is no `gh`, or it is not signed in.
    if (!error.fatal) process.exitCode = 1;
  }
}
