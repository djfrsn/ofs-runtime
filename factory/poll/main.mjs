// Says which landing on main left something broken, as a poll trigger's command does
// (docs/execution.md, "Poll triggers"; docs/delivery.md, "When the target branch is red"). It prints one JSON object
// for each repair to start, or nothing.
//
// It reads the runs of the workflow `ci` that a push to main started. The newest one that ended says
// what is broken now. Each of its failures is followed back through the red runs before it to the run
// where it was seen first, and the failures that began in one run are one item: one repair. The key is
// that run, and one key starts one task, ever. So
//
// - a failure that stands while its repair is under way starts no second one, however many landings
//   are tested meanwhile;
// - another failure, which came with a later landing, has a repair of its own;
// - what the newest run no longer shows starts nothing.
//
// While a red run of the stretch runs again, for its mend task, nothing is said: which failures stand
// is not known then. A forge that is not signed in is nothing to watch: nothing is listed, with a
// sentence on standard error. One that was asked and did not answer is exit code 1, so the poll is
// tried again at its next due time.
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  changeOf,
  failuresOf,
  HOST,
  mainRunsPath,
  namesOf,
  passed,
  REPOSITORY,
  runsAt,
  showsGone,
  tested,
} from "../land/runs.mjs";
import { answer, plain } from "../land/queue.mjs";

export { HOST, REPOSITORY };
const BRANCH = "main";
/** Most failures and landings a request names. */
const FAILURES = 10;
const LANDINGS = 40;

/** Where the forge lists the commits from one to another. */
export const comparePath = (from, to) => `repos/${REPOSITORY}/compare/${from}...${to}`;

/**
 * What is broken on main and since when, from its runs, newest first: `{ run, failures, before }`,
 * where `run` is the one in which these failures were seen first and `before` the newest
 * one before it that shows them not there. `failures` reads what failed in a run.
 */
export function brokenOf(runs, failures) {
  // One that runs again can take a failure away, or keep it: its mend task looks at it now.
  const newest = runs.findIndex(tested);
  if (newest === -1 || passed(runs[newest])) return [];
  const green = runs.findIndex(passed);
  const stretch = green === -1 ? runs : runs.slice(0, green);
  if (stretch.some((run) => run.run_attempt > 1 && run.status !== "completed")) return [];
  const line = runs.filter(tested);
  const reds = stretch.filter(tested);
  const failedIn = reds.map((run) => failures(run));
  const found = new Map();
  for (const failure of failedIn[0]) {
    let first = 0;
    // Past a run that could not say whether it is there: it had no build, or was cut off.
    let at = 1;
    for (; at < reds.length && !showsGone(failedIn[at], failure); at += 1)
      if (failedIn[at].some(({ key }) => key === failure.key)) first = at;
    const known = found.get(first) ?? { run: reds[first], failures: [], ends: 0 };
    known.failures.push(failure);
    known.ends = Math.max(known.ends, at);
    found.set(first, known);
  }
  return [...found.values()].map(({ ends, ...one }) => ({ ...one, before: line[ends] }));
}

/** The commits that landed after `before`, up to the one of `run`, oldest first; none when not known. */
function landingsOf({ run, before }) {
  if (before === undefined) return [];
  const { commits } = answer(HOST, [comparePath(before.head_sha, run.head_sha)], "");
  return (commits ?? []).map(({ sha, commit }) => changeOf(sha, commit.message));
}

/** One landing, with the pull request, the task and the ticket its commit names. */
function lineOf({ sha, title, pull, task, ticket }) {
  const names = [pull && `pull request #${pull}`, task && `task ${task}`, ticket && `ticket ${ticket}`];
  const known = names.filter(Boolean).join(", ");
  return `- ${sha} "${title}"${known && `: ${known}`}`;
}

/** What landed since the last tested commit: the cause when it is one change, else the suspects. */
function landedText(landings) {
  if (landings.length === 0)
    return "The cause is not known: which changes landed since the last tested commit could not be told.";
  const listed = landings.slice(-LANDINGS).map(lineOf);
  const more = landings.length - LANDINGS;
  if (more > 0) listed.unshift(`- ${more} older ones, which are not listed here`);
  const what =
    landings.length === 1
      ? "one change, so it is the cause"
      : `${landings.length} changes. Each is a suspect, and which one is the cause is not known here`;
  return `Landed since the last tested commit: ${what}:\n\n${listed.join("\n")}`;
}

/** The item of one repair. */
export function itemOf(broken, landings) {
  const { run, failures } = broken;
  const more = failures.length - FAILURES;
  const names = failures.slice(0, FAILURES).map(({ system, name }) => `- ${plain(name, 300)} (${system})`);
  if (more > 0) names.push(`- and ${more} more, which the run lists`);
  const [{ system }] = failures;
  return {
    key: `${run.head_sha}:${run.id}`,
    ticket: `X-heal-${system.toLowerCase()}`,
    request: [
      `${BRANCH} is red. This failed there and did not fail before:`,
      names.join("\n"),
      `The run: ${run.html_url} on ${run.head_sha}`,
      landedText(landings),
      "The stage `mend` ran it again and says in its outputs (`facts`) what it found: the landing, when it could be told, and the errors. First do what `start` in those outputs says, if it is there. Then mend what failed and keep what the landing was for; change nothing else. Where the test is wrong and not the change, correct the test, or delete it when it only pins down an old detail, and say which it was.",
    ].join("\n\n"),
    criteria: [
      `Given ${BRANCH} with this change, when it is tested, then none of these fail any more: ${namesOf(failures, 600)}. A test may be gone when it only pinned down an old detail.`,
      "Given the landing that brought the failure, then this change either keeps what that landing was for, or is a revert of it and nothing else.",
    ],
  };
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  try {
    for (const broken of brokenOf(runsAt(mainRunsPath), failuresOf))
      process.stdout.write(`${JSON.stringify(itemOf(broken, landingsOf(broken)))}\n`);
  } catch (error) {
    process.stderr.write(`main: ${error.message}\n`);
    // `fatal`: there is no `gh`, or it is not signed in.
    if (!error.fatal) process.exitCode = 1;
  }
}
