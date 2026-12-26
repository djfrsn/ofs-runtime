// Lands a task's pull request and learns what became of it: the command of a command stage that
// is run again later (docs/delivery.md, "Landing"). Each run does one step and exits:
//
//   0   the outcome is in the outputs file:
//       { "result": "merged", "commit": "<the commit on the target branch>" }
//       { "result": "behind", "reason": "..." }   it conflicts with its target: take the target in
//       { "result": "failed", "reason": "..." }   checks failed twice, or the queue dropped it twice
//   75  not there yet: run again later. The outputs file says what it waits for, as
//       { "waiting": "landing: in the merge queue, position 2, checks running" }, which the
//       runtime shows with the task; with x-ofs.run.retry.unchangedSeconds a change of it
//       counts as progress;
//   1   anything else, a pull request closed without being merged included, with one sentence
//       on standard error, which the task's failure reason then carries.
//
// It keeps no state of its own. What to do is decided from the pull request on the forge and
// from the time this visit of the stage started, so a second run and a run after a crash are safe
// (a factory may declare that: x-ofs.run.rerun). Whether the failed checks of a commit were run
// again already is the forge's to say too: a workflow run of that commit whose attempt is above one.
//
// Environment: PULL_REQUEST (the address, from the delivering stage's output), LAND_BY (how it
// lands: "queue", the default, adds it to the forge's merge queue; "merge" merges it, by
// LAND_MERGE_METHOD, default SQUASH; "person" only waits for a person to merge it; "direct"
// hands the run to `direct.mjs`, which pushes it on the factory's own check and reads its own
// environment),
// LAND_COMPLETE (what ends the task as completed: "merged", the default, or "delivered"),
// LAND_RERUN (what follows the first failure of the checks of a commit: "once", the default, has
// the forge run the failed jobs again and waits; "never" ends as failed at once), and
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
/**
 * How long after a failed run ended, or after the visit started if that is later, a rerun the
 * forge refuses is asked for again. Just after a rerun the forge's list of runs can still show
 * the old attempt as ended, so the next look asks once more and is refused (`gh` says "run <id>
 * cannot be rerun; ..." with the forge's own words, which are not documented): that is this
 * script's own rerun under way, not a failure. A refusal that lasts longer than this is one.
 */
const RERUN_SETTLES_MS = 10 * 60_000;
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
  "id state isDraft mergeable baseRefName baseRefOid baseRef { target { oid } } headRefOid " +
  "mergeCommit { oid } " +
  "mergeQueue { id } mergeQueueEntry { position state } " +
  "commits(last: 1) { nodes { commit { parents { totalCount } statusCheckRollup { state " +
  "contexts(first: 100) { nodes { __typename ... on CheckRun { name conclusion } " +
  "... on StatusContext { context state } } } } } } } " +
  "timelineItems(last: 50, itemTypes: [ADDED_TO_MERGE_QUEUE_EVENT, REMOVED_FROM_MERGE_QUEUE_EVENT]) " +
  "{ nodes { __typename ... on AddedToMergeQueueEvent { createdAt } " +
  "... on RemovedFromMergeQueueEvent { id createdAt reason } } } } } }";

/** Adds the pull request to the queue. */
export const ADD =
  "mutation($id: ID!) { enqueuePullRequest(input: { pullRequestId: $id }) { mergeQueueEntry { position state } } }";

/** Merges the pull request, for a target branch without a queue (LAND_BY=merge). */
export const MERGE =
  "mutation($id: ID!, $method: PullRequestMergeMethod!) { mergePullRequest(input: " +
  "{ pullRequestId: $id, mergeMethod: $method }) { pullRequest { state } } }";

/** Reads the checks of the commit a removal names. */
export const CHECKS =
  "query($id: ID!) { node(id: $id) { ... on RemovedFromMergeQueueEvent { beforeCommit { " +
  "statusCheckRollup { contexts(first: 100) { nodes { __typename " +
  "... on CheckRun { name conclusion } ... on StatusContext { context state } } } } } } } }";

/** Reads whether somebody turned the pull request into a draft after it was opened. */
export const DRAFTED =
  "query($url: URI!) { resource(url: $url) { ... on PullRequest { " +
  "timelineItems(last: 1, itemTypes: [CONVERT_TO_DRAFT_EVENT]) { nodes { __typename } } } } }";

/** The words of `gh` that take a pull request out of draft. */
export const readyCall = (url) => ["pr", "ready", url];

/** One line of plain text, cut to `limit` characters. */
export function plain(text, limit) {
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
 * One call of `gh`, run to its end: what it printed, or an error that says what to do.
 * `advice` is what a person does when the forge itself refuses the call.
 */
export function gh(host, args, advice) {
  const run = spawnSync("gh", args, {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    timeout: 60_000,
  });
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
    const refused = said || `gh exit code ${run.status}`;
    throw new Error(advice ? `${refused}; ${advice}` : refused);
  }
  return run.stdout;
}

/** What `gh api` answered, as JSON. */
export function answer(host, args, advice) {
  const said = gh(host, ["api", ...args, "--hostname", host], advice);
  try {
    return JSON.parse(said);
  } catch {
    throw new Error("gh did not answer with JSON; run ofs retry to ask again");
  }
}

/** One GraphQL call: the answer's `data`. */
export function ask(host, query, variables, advice) {
  const fields = Object.entries(variables).flatMap(([name, value]) => [
    "-f",
    `${name}=${value}`,
  ]);
  return answer(host, ["graphql", "-f", `query=${query}`, ...fields], advice).data;
}

/** Where the forge lists the workflow runs of a commit, each with its `run_attempt`. */
export const runsPath = (repo, head) =>
  `repos/${repo}/actions/runs?head_sha=${head}&per_page=100`;

/** Where the forge lists the jobs of one attempt of a workflow run. */
export const jobsPath = (repo, run, attempt) =>
  `repos/${repo}/actions/runs/${run}/attempts/${attempt}/jobs?per_page=100`;

/** The words of `gh` that have the forge run the failed jobs of a workflow run again. */
export const rerunCall = (host, repo, run) => [
  "run",
  "rerun",
  String(run),
  "--failed",
  "--repo",
  `${host}/${repo}`,
];

/** The words of `gh` that print the output of a job's failed steps. */
export const logCall = (host, repo, job) => [
  "run",
  "view",
  "--job",
  String(job),
  "--log-failed",
  "--repo",
  `${host}/${repo}`,
];

/** Whether this conclusion or state, in either case, is a failure. */
export const isFailed = (how) => FAILED.has(String(how ?? "").toUpperCase());

/** The names of the checks among `nodes` that failed. */
function failedNames(nodes) {
  return (nodes ?? [])
    .filter((check) => isFailed(check.conclusion ?? check.state))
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
export const LIMITED = /rate limit|abuse detection|HTTP 429/i;
export const BROKEN = /HTTP 5\d\d/;

/** What the task says while a call the forge did not answer is asked again. */
function unanswered(error) {
  if (LIMITED.test(error.message))
    return "landing: the forge is limiting requests (rate limit), asking again later";
  return plain(`landing: the forge did not answer, asking again (${error.message})`, 200);
}

/** The jobs that failed in the attempt before the last one of each of `runs`, by name. */
function failedBefore(at, runs) {
  try {
    const names = runs.flatMap((run) =>
      failedNames(
        answer(at.host, [jobsPath(at.repo, run.id, run.run_attempt - 1)], "").jobs,
      ),
    );
    return names.join(", ") || "the forge named none";
  } catch {
    return "the forge did not say which";
  }
}

/**
 * The checks of the pull request's newest commit failed (`names`). The first time, the forge is
 * asked to run the failed jobs of that commit's workflow runs again, once all of them have ended,
 * and the landing waits; a failure after that ends it. "After that" is read from the forge and
 * kept nowhere else: a run of this commit whose attempt is above one was run again, by this
 * script or by a person. A new commit has new runs, so it starts again by itself.
 */
function failedChecks(at, names) {
  const failed = (first, more = "") => ({
    result: "failed",
    reason: plain(`${first} on ${at.url}: ${names}${more}`, REASON_LIMIT),
  });
  if (at.rerun === "never" || !at.head) return failed("checks failed");
  /** A call that was not answered for the forge's own reasons is asked again; any other ends it. */
  const unless = (error, more) => {
    if (error.fatal) throw error;
    if (LIMITED.test(error.message) || BROKEN.test(error.message))
      return { waiting: unanswered(error) };
    return failed("checks failed", `; ${more}: ${error.message}`);
  };
  let runs;
  try {
    runs = answer(at.host, [runsPath(at.repo, at.head)], "").workflow_runs ?? [];
  } catch (error) {
    return unless(error, "whether they were run again could not be read");
  }
  const again = runs.filter((run) => run.run_attempt > 1);
  const once = `landing: checks failed once on ${plain(names, 120)}; running them again`;
  if (runs.some((run) => run.status !== "completed"))
    return {
      waiting:
        again.length > 0
          ? once
          : `landing: checks failed on ${plain(names, 100)}; its run has to end before they are run again`,
    };
  const ended = runs.filter((run) => isFailed(run.conclusion));
  // A check that no workflow run of this commit reported: nothing here can run it again.
  if (ended.length === 0) return failed("checks failed");
  if (again.length > 0)
    return failed(
      "checks failed twice",
      `; the first time, before they were run again: ${failedBefore(at, again)}`,
    );
  for (const run of ended) {
    try {
      gh(at.host, rerunCall(at.host, at.repo, run.id), "");
    } catch (error) {
      const refused = unless(error, "the forge did not run them again");
      const since = Math.max(Date.parse(run.updated_at ?? "") || 0, at.started);
      if (refused.waiting !== undefined || Date.now() - since > RERUN_SETTLES_MS)
        return refused;
      return {
        waiting: plain(
          `landing: checks failed once on ${plain(names, 60)}; the forge does not run them again yet, asking again (${error.message})`,
          200,
        ),
      };
    }
  }
  return { waiting: once };
}

/**
 * Takes a pull request that was opened as a draft out of draft, so that the forge can merge it:
 * a factory can deliver one (`x-ofs.deliver.draft`). One that somebody turned into a draft later is left
 * alone, and the forge then refuses it. Returns whether it did.
 */
function outOfDraft(host, url) {
  const drafted = ask(host, DRAFTED, { url }, "")?.resource?.timelineItems?.nodes ?? [];
  if (drafted.length > 0) return false;
  gh(host, readyCall(url), "");
  return true;
}

/** The states of a queue's entry, in the words of the `waiting` line. */
const ENTRY_STATES = new Map([
  ["AWAITING_CHECKS", "checks running"],
  ["MERGEABLE", "ready to merge"],
  ["UNMERGEABLE", "not mergeable"],
]);

/**
 * Where the entry stands: ", position 2, checks running", without what the forge left out. The
 * length of the queue is not said: it grows behind an entry that stands still, and a line that
 * changes counts as progress.
 */
function place(entry) {
  const state = plain(entry?.state, 40);
  const said = ENTRY_STATES.get(state) ?? state.toLowerCase().replaceAll("_", " ");
  const position = Number.isInteger(entry?.position) ? `, position ${entry.position}` : "";
  return position + (said && `, ${said}`);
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
 * bounded here or by the stage: one add again after a drop in a visit, the failed checks of a
 * commit run again once, and the stage's `x-ofs.run.retry` limits for the waiting.
 */
function step(env) {
  const url = env.PULL_REQUEST ?? "";
  const [, host, repo] =
    /^https:\/\/([^/\s]+)\/([^/\s]+\/[^/\s]+)\/pull\/\d+$/.exec(url) ?? [];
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
    throw new Error(`LAND_BY is ${plain(by, 40)}; it is queue, merge, person or direct`);
  const rerun = env.LAND_RERUN || "once";
  if (rerun !== "once" && rerun !== "never")
    throw new Error(`LAND_RERUN is ${plain(rerun, 40)}; it is once or never`);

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
  if (pull.mergeQueueEntry)
    return { waiting: `landing: in the merge queue${place(pull.mergeQueueEntry)}` };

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
    // The target as it is now. `baseRefOid` is the target when the branch was last pushed: a
    // branch that took that in still conflicts with what has merged since, and would wait here
    // for a forge that has nothing more to read.
    const target = pull.baseRef?.target?.oid ?? pull.baseRefOid;
    if (holds(target))
      return { waiting: `landing: took in ${base}, the forge is reading the branch again` };
    return {
      result: "behind",
      reason: `${url} conflicts with ${base} at ${plain(target, 64)}`,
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
    return failedChecks(
      { url, host, repo, head: pull.headRefOid, rerun, started },
      failedNames(rollup.contexts?.nodes).join(", ") || "the forge named none",
    );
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
  let entry;
  let readied = false;
  try {
    if (pull.isDraft === true) readied = outOfDraft(host, url);
    if (by === "queue")
      entry = ask(host, ADD, { id: pull.id }, "")?.enqueuePullRequest?.mergeQueueEntry;
    else ask(host, MERGE, { id: pull.id, method: env.LAND_MERGE_METHOD || "SQUASH" }, "");
  } catch (error) {
    if (error.fatal) throw error;
    // A limit or an error of the forge's own is never a failed landing: it is asked again.
    if (LIMITED.test(error.message) || BROKEN.test(error.message))
      return { waiting: unanswered(error) };
    const said = plain(`the forge did not take ${url}: ${error.message}`, REASON_LIMIT);
    // With no checks reported yet (just after a push), or just out of draft, a refusal is the
    // forge not being ready.
    if (!rollup || readied) return { waiting: plain(`landing: ${said}; asking again`, 200) };
    return { result: "failed", reason: said };
  }
  if (by === "merge") return { waiting: "landing: merging" };
  return {
    waiting:
      drops.length === 0
        ? `landing: in the merge queue${place(entry)}`
        : plain(`landing: in the merge queue again${place(entry)}, after it dropped the pull request once (${again})`, 200),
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
  // "direct" is a landing of its own, without the forge's checks or queue: `direct.mjs`, loaded
  // only then, so a factory that does not land that way needs this file alone.
  if (process.env.LAND_BY === "direct") {
    await (await import("./direct.mjs")).main(process.env);
  } else {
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
}
