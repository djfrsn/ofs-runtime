// Lists the target branch's newest commit when a check its rules require has failed there, as a
// poll trigger's command does (docs/execution.md, "Poll triggers"; docs/delivery.md, "When the
// target branch is red"). It prints one JSON object, or nothing:
//
// - a required check failed, none that reported still runs, and the failed one's run has ended: one
//   item. Its key is the commit and the check, and one key starts one task, ever. With several
//   failed checks it is the first by name and the request names the others. Waiting for all of
//   them keeps the key the same from one poll to the next; a rerun that mends only the first of
//   them gives the commit a second key;
// - no required check failed, or one is still running: nothing;
// - no forge to ask (`gh` is not installed or not signed in): nothing, with a sentence on
//   standard error. A factory without a forge has nothing to watch;
// - a forge that was asked and did not answer: exit code 1, so the poll is logged as failed and
//   tried again at its next due time.
//
// "Required" is what the rules of the branch on the forge name (its rulesets). It reads the forge
// and changes nothing there.
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { answer, ask, isFailed } from "../land/queue.mjs";

export const HOST = "github.com";
export const REPOSITORY = "gigabrain-os/ofs-runtime";
const BRANCH = "main";
/** Longest key the runtime takes, in characters. */
const KEY_LIMIT = 256;
const PASSED = new Set(["SUCCESS", "NEUTRAL"]);

/** Reads one commit (`$at`: a ref or a commit id) and every check that reported on it. */
export const COMMIT =
  "query($owner: String!, $name: String!, $at: String!) { repository(owner: $owner, name: $name) " +
  "{ object(expression: $at) { ... on Commit { oid messageHeadline statusCheckRollup { " +
  "contexts(first: 100) { nodes { __typename ... on CheckRun { name status conclusion startedAt " +
  "detailsUrl checkSuite { status workflowRun { databaseId } } } " +
  "... on StatusContext { context state targetUrl } } } } } } } }";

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

/** One reported check in one shape: a check run, or a status of an outside system. */
function reported(node) {
  if (node.__typename === "StatusContext")
    return {
      name: node.context,
      ended: !["PENDING", "EXPECTED"].includes(node.state),
      how: node.state,
      url: node.targetUrl ?? "",
      started: "",
    };
  return {
    name: node.name,
    // The run of a failed check has to end before its jobs can be run again.
    ended:
      node.status === "COMPLETED" &&
      (!isFailed(node.conclusion) || (node.checkSuite?.status ?? "COMPLETED") === "COMPLETED"),
    how: node.conclusion,
    url: node.detailsUrl ?? "",
    run: node.checkSuite?.workflowRun?.databaseId,
    // One that has not started is newer than any that has.
    started: node.startedAt ?? "9999",
  };
}

/**
 * How the required checks of a commit stand: `failed` (with the failed ones by name), `pending`,
 * `green`, or `none` when one of them never reported or was only skipped. A check that ran again
 * in the same workflow run counts by its newest report. `runs` are the workflow runs behind them.
 */
export function standing(commit, required) {
  const newest = new Map();
  for (const check of (commit.statusCheckRollup?.contexts?.nodes ?? []).map(reported)) {
    if (!required.includes(check.name)) continue;
    const key = `${check.name}\n${check.run ?? ""}`;
    const known = newest.get(key);
    if (known === undefined || check.started >= known.started) newest.set(key, check);
  }
  const checks = [...newest.values()].toSorted((a, b) => (a.name < b.name ? -1 : 1));
  const failed = checks.filter((check) => check.ended && isFailed(check.how));
  const runs = [...new Set(checks.map((check) => check.run).filter(Boolean))];
  const passed = (name) => checks.some((check) => check.name === name && PASSED.has(check.how));
  let state = "none";
  if (checks.some((check) => !check.ended)) state = "pending";
  else if (failed.length > 0) state = "failed";
  else if (required.length > 0 && required.every(passed)) state = "green";
  return { state, failed, runs };
}

/** The required checks that failed on a commit, by name, also while others or their run go on. */
export const failing = (commit, required) =>
  new Set(
    (commit.statusCheckRollup?.contexts?.nodes ?? [])
      .map(reported)
      .filter((check) => required.includes(check.name) && isFailed(check.how))
      .map((check) => check.name),
  );

/** The items for the target's newest commit: one when it is red, else none. */
export function itemsOf(commit, required, branch = BRANCH) {
  const { state, failed } = standing(commit, required);
  if (state !== "failed") return [];
  const [first] = failed;
  const others = [...new Set(failed.map((check) => check.name))].filter(
    (name) => name !== first.name,
  );
  const also = others.length > 0 ? ` (failed as well: ${others.join(", ")})` : "";
  return [
    {
      key: `${commit.oid}:${first.name}`.slice(0, KEY_LIMIT),
      ticket: `RED-${commit.oid.slice(0, 12)}`,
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

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  try {
    const required = requiredChecks(BRANCH);
    if (required.length === 0)
      process.stderr.write(`main: the rules of ${BRANCH} require no check; nothing to watch\n`);
    else
      for (const item of itemsOf(readCommit(`refs/heads/${BRANCH}`), required))
        process.stdout.write(`${JSON.stringify(item)}\n`);
  } catch (error) {
    process.stderr.write(`main: ${error.message}\n`);
    // `fatal`: there is no `gh`, or it is not signed in.
    if (!error.fatal) process.exitCode = 1;
  }
}
