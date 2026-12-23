// Lands a task's pull request and learns what became of it: the command of a command stage that
// is run again later (docs/delivery.md, "Landing"). Each run does one step and exits:
//
//   0   the outcome is in the outputs file:
//       { "result": "merged", "commit": "<the commit on the target branch>" }
//       { "result": "behind", "reason": "..." }   it conflicts with its target: take the target in
//       { "result": "failed", "reason": "..." }   checks failed, or the queue dropped it twice
//   75  not there yet: run again later. The outputs file says what it waits for, as
//       { "waiting": "landing: in the merge queue" }, which the runtime shows with the task;
//   1   anything else, a pull request closed without being merged included, with one sentence
//       on standard error, which the task's failure reason then carries.
//
// It keeps no state of its own. What to do is decided from the pull request on the forge and
// from the time this visit of the stage started, so a second run and a run after a crash are safe
// (a factory may declare that: x-ofs.run.rerun).
//
// Environment: PULL_REQUEST (the address, from the delivering stage's output), LAND_BY (how it
// lands: "queue", the default, adds it to the forge's merge queue; "merge" merges it, by
// LAND_MERGE_METHOD, default SQUASH; "person" only waits for a person to merge it), and
// LAND_COMPLETE (what ends the task as completed: "merged", the default, or "delivered"), and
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

/**
 * Reads the pull request: whether it merges, the checks of its newest commit, its place in the
 * queue and what the queue did with it.
 */
export const READ =
  "query($url: URI!) { resource(url: $url) { ... on PullRequest { " +
  "id state mergeable baseRefName baseRefOid mergeCommit { oid } " +
  "mergeQueue { id } mergeQueueEntry { state } " +
  "commits(last: 1) { nodes { commit { parents { totalCount } statusCheckRollup { state " +
  "contexts(first: 100) { nodes { __typename ... on CheckRun { name conclusion } " +
  "... on StatusContext { context state } } } } } } } " +
  "timelineItems(last: 50, itemTypes: [ADDED_TO_MERGE_QUEUE_EVENT, REMOVED_FROM_MERGE_QUEUE_EVENT]) " +
  "{ nodes { __typename ... on AddedToMergeQueueEvent { createdAt } " +
  "... on RemovedFromMergeQueueEvent { id createdAt reason } } } } } }";

/** Adds the pull request to the queue. */
export const ADD =
  "mutation($id: ID!) { enqueuePullRequest(input: { pullRequestId: $id }) { mergeQueueEntry { state } } }";

/** Merges the pull request, for a target branch without a queue (LAND_BY=merge). */
export const MERGE =
  "mutation($id: ID!, $method: PullRequestMergeMethod!) { mergePullRequest(input: " +
  "{ pullRequestId: $id, mergeMethod: $method }) { pullRequest { state } } }";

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

/** An error that asking again later cannot cure: the task fails with its sentence. */
function fatal(message) {
  return Object.assign(new Error(message), { fatal: true });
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
    throw fatal(
      "the GitHub CLI (gh) is not on the PATH of the commands the runtime runs; install it from cli.github.com, sign it in with gh auth login, then run ofs retry",
    );
  if (run.error)
    throw new Error(
      `gh could not be run to its end (${run.error.code ?? run.error.message}); run ofs retry, which goes on from the pull request's state`,
    );
  if (run.status !== 0) {
    const said = plain(run.stderr, 300);
    if (run.status === 4 || /gh auth login|HTTP 401|bad credentials/i.test(said))
      throw fatal(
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

/** The names of the checks among `nodes` that failed. */
function failedNames(nodes) {
  return (nodes ?? [])
    .filter((check) => FAILED.has(check.conclusion ?? check.state))
    .map((check) => check.name ?? check.context);
}

/** The forge's own reason for a removal first, then the failed checks of the commit it names. */
function dropped(host, removal) {
  let checks = [];
  try {
    const commit = ask(host, CHECKS, { id: removal.id }, "")?.node?.beforeCommit;
    checks = failedNames(commit?.statusCheckRollup?.contexts?.nodes);
  } catch {
    // the removal and its reason are known without them
  }
  const reason = removal.reason || "the forge gave no reason";
  return checks.length > 0
    ? `${reason}; failed checks: ${checks.join(", ")}`
    : reason;
}

/** The forge said this caller asks too often, or failed by itself (a 5xx answer). */
const LIMITED = /rate limit|abuse detection|HTTP 429/i;
const BROKEN = /HTTP 5\d\d/;

/** What the task says while a call the forge did not answer is asked again. */
function unanswered(error) {
  if (LIMITED.test(error.message))
    return "landing: the forge is limiting requests (rate limit), asking again later";
  return plain(`landing: the forge did not answer, asking again (${error.message})`, 200);
}

/** Whether the task's branch here already holds `commit`: then the forge has not caught up. */
function holds(commit) {
  if (!/^[0-9a-f]{40,64}$/.test(commit ?? "")) return false;
  const run = spawnSync("git", ["merge-base", "--is-ancestor", commit, "HEAD"], {
    stdio: "ignore",
    timeout: 60_000,
  });
  return run.status === 0;
}

/**
 * One step: the outcome when there is one, or `{ waiting }` to run again later. Every loop is
 * bounded here or by the stage: one add again after a drop in a visit, and the stage's
 * `x-ofs.run.retry` limits for the waiting.
 */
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
  const by = env.LAND_BY || "queue";
  if (!["queue", "merge", "person"].includes(by))
    throw new Error(`LAND_BY is ${plain(by, 40)}; it is queue, merge or person`);

  const unread = `${url} could not be read: check the address and what gh is signed in as, then run ofs retry`;
  let pull;
  try {
    pull = ask(host, READ, { url }, unread)?.resource;
  } catch (error) {
    if (error.fatal) throw error;
    // A forge that does not answer for a moment is waited out, within the stage's limits.
    return { waiting: unanswered(error) };
  }
  if (!pull?.id) throw new Error(unread);
  if (pull.state === "MERGED")
    return { result: "merged", commit: pull.mergeCommit?.oid ?? "" };
  if (pull.state !== "OPEN")
    throw fatal(
      `${url} was closed without being merged; reopen it and run ofs retry, or cancel the task`,
    );
  if (by === "person") return { waiting: `waiting: a person must merge ${url}` };
  if (pull.mergeQueueEntry) return { waiting: "landing: in the merge queue" };

  // This visit's part of the timeline, oldest first as the forge gives it: from the first add
  // the visit made. What the queue did before that was answered by an earlier visit.
  const all = pull.timelineItems.nodes;
  const first = all.findIndex(
    (event) =>
      event.__typename === "AddedToMergeQueueEvent" &&
      Date.parse(event.createdAt) >= started - CLOCK_ALLOWANCE_MS,
  );
  const events = first === -1 ? [] : all.slice(first);
  const drops = events.filter(
    (event) =>
      event.__typename === "RemovedFromMergeQueueEvent" &&
      !/^merged$/i.test(event.reason ?? ""),
  );
  const last = events.at(-1);
  // Added and neither in the queue nor removed, or removed as merged while the pull request
  // still reads as open: the forge has not caught up with itself, so ask again.
  if (last !== undefined && !drops.includes(last))
    return { waiting: "landing: in the merge queue" };

  const base = pull.baseRefName;
  if (pull.mergeable === "CONFLICTING") {
    if (holds(pull.baseRefOid))
      return { waiting: `landing: took in ${base}, the forge is reading the branch again` };
    return {
      result: "behind",
      reason: `${url} conflicts with ${base} at ${plain(pull.baseRefOid, 64)}`,
    };
  }
  if (pull.mergeable !== "MERGEABLE")
    return { waiting: `landing: the forge is working out whether the branch merges into ${base}` };
  const again = drops.length > 0 ? dropped(host, drops.at(-1)) : "";
  if (drops.length > 1)
    return {
      result: "failed",
      reason: plain(`the merge queue dropped ${url} twice in a row; the last time: ${again}`, REASON_LIMIT),
    };

  const commit = pull.commits?.nodes?.[0]?.commit;
  const rollup = commit?.statusCheckRollup;
  if (rollup?.state === "FAILURE" || rollup?.state === "ERROR")
    return {
      result: "failed",
      reason: plain(
        `checks failed on ${url}: ${failedNames(rollup.contexts?.nodes).join(", ") || "the forge named none"}`,
        REASON_LIMIT,
      ),
    };
  if (rollup?.state === "PENDING" || rollup?.state === "EXPECTED")
    return {
      waiting:
        (commit?.parents?.totalCount ?? 1) > 1
          ? `landing: took in ${base}, checks running again`
          : "landing: checks running",
    };

  if (by === "queue" && !pull.mergeQueue)
    throw new Error(
      `the target branch ${base} of ${url} has no merge queue; turn one on in the repository's rules, or set LAND_BY to merge or person`,
    );
  try {
    if (by === "queue") ask(host, ADD, { id: pull.id }, "");
    else ask(host, MERGE, { id: pull.id, method: env.LAND_MERGE_METHOD || "SQUASH" }, "");
  } catch (error) {
    if (error.fatal) throw error;
    // A limit or an error of the forge's own is never a failed landing: it is asked again.
    if (LIMITED.test(error.message) || BROKEN.test(error.message))
      return { waiting: unanswered(error) };
    const said = plain(`the forge did not take ${url}: ${error.message}`, REASON_LIMIT);
    // With no checks reported yet (just after a push) a refusal is the forge not being ready.
    if (!rollup) return { waiting: plain(`landing: ${said}; asking again`, 200) };
    return { result: "failed", reason: said };
  }
  if (by === "merge") return { waiting: "landing: merging" };
  return {
    waiting:
      drops.length === 0
        ? "landing: in the merge queue"
        : plain(`landing: in the merge queue again, after it dropped the pull request once (${again})`, 200),
  };
}

/**
 * What "completed" means for the task (LAND_COMPLETE): "merged", the default, waits until the
 * change is on the target branch; "delivered" ends the stage after this one step with the pull
 * request open, as { "result": "delivered", "landing": "<where it stands>" }, and nothing waits.
 */
function settled(outcome, env) {
  const complete = env.LAND_COMPLETE || "merged";
  if (complete !== "merged" && complete !== "delivered")
    throw new Error(
      `LAND_COMPLETE is ${plain(complete, 40)}; it is merged or delivered`,
    );
  if (complete === "merged" || outcome.result === "merged") return outcome;
  return {
    result: "delivered",
    landing: outcome.waiting ?? `${outcome.result}: ${outcome.reason}`,
  };
}

// The real path: node resolves a link in the path of the script it runs, and a run that did
// nothing would read as a success without outputs.
const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  try {
    const outcome = settled(step(process.env), process.env);
    writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify(outcome));
    if (outcome.waiting !== undefined) {
      process.stdout.write(`${outcome.waiting}\n`);
      process.exitCode = RETRY;
    }
  } catch (error) {
    process.stderr.write(`queue: ${error.message}\n`);
    process.exitCode = 1;
  }
}
