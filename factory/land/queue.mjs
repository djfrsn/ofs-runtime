// Puts a task's pull request into the forge's merge queue and learns what the queue did with it:
// the command of a command stage that is run again later (docs/delivery.md, "Landing through a
// merge queue"). Each run does one step and exits:
//
//   0   the outcome is in the outputs file: { "result": "merged" }, or
//       { "result": "rejected", "reason": "..." };
//   75  the pull request is in the queue, or was just added: run again later;
//   1   anything else, with one sentence on standard error.
//
// It keeps no state of its own. What to do is decided from the pull request on the forge and
// from the time this visit of the stage started, so a second run and a run after a crash are safe.
//
// Environment: PULL_REQUEST (the address, from the delivering stage's output), and
// OFS_VISIT_STARTED_AT and OFS_OUTPUTS_FILE, which the runtime sets.
import { spawnSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const RETRY = 75;
/** The longest reason written to the outputs, in characters: it goes into an agent's prompt. */
export const REASON_LIMIT = 1000;
/**
 * The forge's times are by its own clock and in whole seconds, the visit's start by this
 * machine's. An add this much before the start still counts as this visit's; a rework between
 * two visits takes far longer.
 */
const CLOCK_ALLOWANCE_MS = 60_000;
const FAILED = new Set([
  "ACTION_REQUIRED",
  "CANCELLED",
  "ERROR",
  "FAILURE",
  "STARTUP_FAILURE",
  "TIMED_OUT",
]);

/** Reads the pull request, its place in the queue and what the queue did with it. */
export const READ =
  "query($url: URI!) { resource(url: $url) { ... on PullRequest { " +
  "id state baseRefName mergeQueue { id } mergeQueueEntry { state } " +
  "timelineItems(last: 50, itemTypes: [ADDED_TO_MERGE_QUEUE_EVENT, REMOVED_FROM_MERGE_QUEUE_EVENT]) " +
  "{ nodes { __typename ... on AddedToMergeQueueEvent { createdAt } " +
  "... on RemovedFromMergeQueueEvent { id createdAt reason } } } } } }";

/** Adds the pull request to the queue. */
export const ADD =
  "mutation($id: ID!) { enqueuePullRequest(input: { pullRequestId: $id }) { mergeQueueEntry { state } } }";

/** Reads the checks of the commit a removal names. */
export const CHECKS =
  "query($id: ID!) { node(id: $id) { ... on RemovedFromMergeQueueEvent { beforeCommit { " +
  "statusCheckRollup { contexts(first: 100) { nodes { __typename " +
  "... on CheckRun { name conclusion } ... on StatusContext { context state } } } } } } } }";

/** One line of plain text, cut to `limit` characters. */
function plain(text, limit) {
  const line = String(text ?? "")
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .trim();
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
}

/**
 * One GraphQL call through `gh`: the answer's `data`, or an error that says what to do.
 * `advice` is what a person does when the forge itself refuses the call.
 */
function ask(host, query, variables, advice) {
  const fields = Object.entries(variables).flatMap(([name, value]) => [
    "-f",
    `${name}=${value}`,
  ]);
  const run = spawnSync(
    "gh",
    ["api", "graphql", "-f", `query=${query}`, "--hostname", host, ...fields],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 60_000 },
  );
  if (run.error?.code === "ENOENT")
    throw new Error(
      "the GitHub CLI (gh) is not on the PATH of the commands the runtime runs; install it from cli.github.com, sign it in with gh auth login, then run ofs retry",
    );
  if (run.error)
    throw new Error(
      `gh could not be run to its end (${run.error.code ?? run.error.message}); run ofs retry, which goes on from the pull request's state`,
    );
  if (run.status !== 0) {
    const said = plain(run.stderr, 300);
    if (run.status === 4 || /gh auth login|HTTP 401|bad credentials/i.test(said))
      throw new Error(
        `gh is not signed in for ${host}; run gh auth login --hostname ${host}, then ofs retry`,
      );
    throw new Error(`${said || `gh exit code ${run.status}`}; ${advice}`);
  }
  try {
    return JSON.parse(run.stdout).data;
  } catch {
    throw new Error("gh did not answer with JSON; run ofs retry to ask again");
  }
}

/** The names of the failed checks of the commit the removal names; none when they cannot be read. */
function failedChecks(host, removal) {
  try {
    const commit = ask(host, CHECKS, { id: removal.id }, "")?.node?.beforeCommit;
    return (commit?.statusCheckRollup?.contexts?.nodes ?? [])
      .filter((check) => FAILED.has(check.conclusion ?? check.state))
      .map((check) => check.name ?? check.context);
  } catch {
    return []; // the removal and its reason are known without them
  }
}

/** The forge's own reason first, then the failed checks. */
function rejection(host, removal) {
  const checks = failedChecks(host, removal);
  const reason = removal.reason || "the forge gave no reason";
  return plain(
    checks.length > 0
      ? `${reason}; failed checks: ${checks.join(", ")}`
      : reason,
    REASON_LIMIT,
  );
}

/** Adds the pull request to the queue; the next run reads what became of it. */
function add(host, url, pull) {
  if (!pull.mergeQueue)
    throw new Error(
      `the target branch ${pull.baseRefName} of ${url} has no merge queue; turn one on in the repository's rules, or take this stage out of the factory`,
    );
  ask(
    host,
    ADD,
    { id: pull.id },
    `the forge did not add ${url} to the merge queue: make it ready to merge (its checks, approvals and conflicts), then run ofs retry`,
  );
}

/** One step: the outcome when there is one, or undefined to run again later. */
function step(env) {
  const url = env.PULL_REQUEST ?? "";
  const host = /^https:\/\/([^/\s]+)\/[^/\s]+\/[^/\s]+\/pull\/\d+$/.exec(url)?.[1];
  if (host === undefined)
    throw new Error(
      "there is no pull request for this task: PULL_REQUEST is not a pull request's address; set it to {{outputs.<the delivering stage>.pullRequest}} in x-ofs.run.env and put this stage after the delivery",
    );
  const started = Date.parse(env.OFS_VISIT_STARTED_AT ?? "");
  if (Number.isNaN(started) || !env.OFS_OUTPUTS_FILE)
    throw new Error(
      "OFS_VISIT_STARTED_AT or OFS_OUTPUTS_FILE is not set; run this script as the command of a command stage, with a runtime that sets both",
    );

  const unread = `${url} could not be read: check the address and what gh is signed in as, then run ofs retry`;
  const pull = ask(host, READ, { url }, unread)?.resource;
  if (!pull?.id) throw new Error(unread);
  if (pull.state === "MERGED") return { result: "merged" };
  if (pull.state !== "OPEN")
    throw new Error(
      `${url} was closed without being merged; reopen it and run ofs retry, or cancel the task`,
    );
  if (pull.mergeQueueEntry) return undefined;

  // Oldest first, as the forge's timeline is.
  const events = pull.timelineItems.nodes;
  const added = events.findLastIndex(
    (event) =>
      event.__typename === "AddedToMergeQueueEvent" &&
      Date.parse(event.createdAt) >= started - CLOCK_ALLOWANCE_MS,
  );
  if (added === -1) {
    add(host, url, pull);
    return undefined;
  }
  const removal = events
    .slice(added + 1)
    .findLast((event) => event.__typename === "RemovedFromMergeQueueEvent");
  // Added and neither in the queue nor removed, or removed as merged while the pull request
  // still reads as open: the forge has not caught up with itself, so ask again.
  if (!removal || /^merged$/i.test(removal.reason ?? "")) return undefined;
  return { result: "rejected", reason: rejection(host, removal) };
}

// The real path: node resolves a link in the path of the script it runs, and a run that did
// nothing would read as a success without outputs.
const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  try {
    const outcome = step(process.env);
    if (outcome === undefined) process.exitCode = RETRY;
    else writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify(outcome));
  } catch (error) {
    process.stderr.write(`queue: ${error.message}\n`);
    process.exitCode = 1;
  }
}
