// Mends main after a landing broke it: the command of the stage `mend`, entered by the task that
// `../poll/main.mjs` starts, and again after each repair of it has landed (docs/delivery.md, "When
// the target branch is red"). It decides by rules and asks no model. It never pushes, and it holds no landing up:
// other changes go on landing, and the repair goes first in their line.
//
//   node mend.mjs           what to do about the failure; after a landing, whether that helped
//   node mend.mjs asks      the gate's condition: exit code 0 when a person has to answer
//   node mend.mjs land      the landing's command (`direct.mjs`), which a repair passes through first
//                           and alone
//   node mend.mjs unasked <target branch> [<remote>]
//                           the `ship` gate's condition: exit code 0 when nobody has to be asked,
//                           because the branch is exactly the revert this stage decided on
//
// The first is run again later, with the exit codes of `queue.mjs`: 0 when the outputs file holds the
// result, 75 with { "waiting": "mend: ..." } when it is not there yet, 1 with one sentence on standard
// error for anything else. The results:
//
//   revert   the task's branch holds the revert, as `commit`: deliver and land it
//   fix      an implementer mends it; the change stays
//   flaky    what failed passed on the same commit: nothing was changed, `flaky` names it
//   green    a newer commit of main passes: nothing is left to mend, or another repair mended it
//   helped   the repair landed and the failure is gone
//   again    the repair landed and the failure is still there: an implementer goes on
//   ask      two repairs did not help: a person decides
//
// The change is taken back out only when all of this holds, and which test or step failed says the
// first: main does not build or start, or a test of the group `data` or `protection` fails
// (`groups.mjs`); it failed twice on the same commit of main; it passes on the tested commit before,
// run again now, and fails from one landing on; and the revert of that landing applies.
//
// When another repair names every test that failed here, this one waits for it (`share.mjs`) and ends
// without a change once main passes, or goes on by itself; else it mends all of them.
//
// Whatever it decides about a failure that stayed, `suspects` in the outputs holds the changes that
// landed since the last tested commit: one is the cause, several are suspects, and none means that no
// earlier tested commit is known.
//
// A run may be repeated after a stop: it decides from the forge and from git. What it keeps is one
// small file in the git folder of the task's worktree: what it asked the forge for and when, and the
// repairs that landed.
//
// Environment: MEND_KEY (`<commit>:<run>`; without it the key of the item that started the task, read
// with `ofs show`), LAND_BASE and LAND_REMOTE as in `direct.mjs`, and what the runtime sets.
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { DRIVERS, fetchTip, git, gitSaid, main as landDirect, plain, within } from "./direct.mjs";
import { groupOf } from "./groups.mjs";
import { answer, gh, isFailed } from "./queue.mjs";
import {
  changeOf,
  failuresOf,
  hides,
  HOST,
  jobsOf,
  mainRunsPath,
  namesOf,
  passed,
  refusal,
  rerun,
  runPath,
  runsAt,
  showsGone,
  startCall,
  SUSPECTS,
  suspectRunsPath,
  tested,
  unanswered,
} from "./runs.mjs";
import { mendedBy, share, STATE_FILE, waitsText } from "./share.mjs";

const RETRY = 75;
/** Repairs that may land without helping before a person is asked. */
const REPAIRS = 2;
/** How long the forge may take to show what it was asked for; after that it counts as refused. */
const SETTLES_MS = 10 * 60_000;
/** How long the search for the landing may take: past it the repair starts without the answer. */
const SEARCH_MS = 60 * 60_000;
/** Most landings that are searched: each is a runner of the forge. */
const SEARCHED = 40;
/** Most failures and files the outputs carry: they go into a prompt. */
const FAILURES = 10;
const FILES = 100;
const REASON = 1000;
/** Who commits a revert in a checkout that names nobody, as the runtime's own commits. */
const NOBODY = ["-c", "user.name=ofs-runtime", "-c", "user.email=ofs-runtime@localhost"];

const wait = (text) => ({ waiting: plain(`mend: ${text}`, 200) });
const now = () => new Date().toISOString();

/** What a git command printed, or an error that says what could not be done and what git said. */
function must(args, what, options) {
  const run = git(args, options);
  if (!run.ok) throw new Error(`git could not ${what}; run ofs retry${gitSaid(run)}`);
  return run.out;
}

// ---- The file this script keeps ----

let stateFile;
function statePath() {
  stateFile ??= join(
    must(["rev-parse", "--absolute-git-dir"], "find the task's worktree"),
    STATE_FILE,
  );
  return stateFile;
}

function readState() {
  try {
    return JSON.parse(readFileSync(statePath(), "utf8"));
  } catch {
    return {};
  }
}

/** Whole or not at all. */
function writeState(more) {
  const file = statePath();
  writeFileSync(`${file}.next`, JSON.stringify({ ...readState(), ...more }));
  renameSync(`${file}.next`, file);
}

// ---- 1. The failure, once more ----

/** `ofs <words> --json` for this task: what it printed. */
function ofs(words, env) {
  const { OFS_TASK_ID: task = "" } = env;
  if (!/^t-[a-z0-9]+$/.test(task)) return "";
  const said = spawnSync(`ofs ${words} ${task} --json`, {
    shell: true,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    timeout: 60_000,
  });
  return said.status === 0 ? said.stdout : "";
}

/** The red commit and the run this task is about, from the item that started it. */
function subject(env) {
  let key = env.MEND_KEY ?? "";
  if (key === "")
    try {
      key = JSON.parse(ofs("show", env)).trigger.key;
    } catch {
      // Said below: a task nobody's poll started names no item.
    }
  const [, red, id] = /^([0-9a-f]{40,64}):(\d+)$/.exec(key) ?? [];
  if (red === undefined)
    throw new Error(
      "this task names no red run of main: it is started by the automation self-healing; for one started by hand, set MEND_KEY to <commit>:<run> in the stage's x-ofs.run.env",
    );
  return { red, id };
}

/** Whether `asked`, a time of ours, is so long ago that the forge will not show it any more. */
const settled = (asked) => Date.now() - Date.parse(asked) > SETTLES_MS;

/**
 * What failed on the red commit and failed again when the forge ran it once more: `{ waiting }`,
 * or `{ failures, twice, flaky }`. `flaky` is what passed the second time.
 */
function onceMore(run) {
  const { first, asked, refused } = readState();
  if (run.status !== "completed") return wait(`main's run ${run.id} has not ended`);
  if (passed(run)) return { failures: [], twice: false, flaky: first ?? [] };
  const cut = run.conclusion === "cancelled";
  if (run.run_attempt === 1 || cut) {
    // Before the request: the reports of this attempt are gone once its jobs run again.
    if (first === undefined && !cut) writeState({ first: failuresOf(run) });
    if (asked === undefined || (cut && settled(asked))) {
      const why = rerun(run);
      writeState({ asked: now(), refused: why });
      return wait(
        why === undefined
          ? "what failed runs once more on the same commit"
          : `the forge did not take the request to run it again (${why})`,
      );
    }
    if (!settled(asked)) return wait("the forge was asked to run once more what failed");
    return {
      failures: readState().first ?? [],
      twice: false,
      flaky: [],
      unsure: `it was not run again: ${refused ?? "the forge did not start it"}`,
    };
  }
  const failures = failuresOf(run);
  const before = new Set((first ?? failures).map(({ key }) => key));
  const still = new Set(failures.map(({ key }) => key));
  const both = failures.filter(({ key }) => before.has(key));
  return {
    // Something else failed the second time: it stands on main now, so it is what is mended.
    failures: both.length > 0 ? both : failures,
    twice: both.length > 0,
    flaky: (first ?? []).filter(({ key }) => !still.has(key)),
  };
}

// ---- 2. What it weighs ----

/** The groups whose failure takes a change back out (docs/quality.md). */
const TAKES_BACK = new Set(["data", "protection"]);

/** The group of each test file as the red commit has it: the task's worktree can be older. */
function groupsAt(commit, files) {
  const root = mkdtempSync(join(tmpdir(), "ofs-groups-"));
  try {
    return new Map(
      files.map((file) => {
        const text = git(["show", `${commit}:${file}`]);
        if (!text.ok) return [file, "ordinary"];
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), text.out);
        return [file, groupOf(file, root)];
      }),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** The failures that take a change back out, each with the `why` of it. */
function weighty(commit, failures) {
  const files = [...new Set(failures.flatMap(({ file }) => file ?? []))];
  const groups = groupsAt(commit, files);
  return failures.flatMap((failure) => {
    if (failure.build) return [{ ...failure, why: "main does not build or start" }];
    const group = groups.get(failure.file);
    return TAKES_BACK.has(group) ? [{ ...failure, why: `a test of the group ${group} fails` }] : [];
  });
}

// ---- 3. The landing ----

const RUNNERS = { Linux: "ubuntu-latest", Windows: "windows-latest", browser: "ubuntu-latest" };

/** What `suspects.yml` runs on each commit: the failures of one system and suite, the first one's. */
function searchFor(failures) {
  const [first] = failures.filter(({ file, build }) => file !== undefined || build);
  if (first === undefined) return undefined;
  const { system } = first;
  const suite = first.build ? "build" : first.suite;
  const files = failures.filter((one) => one.system === system && one.suite === first.suite);
  return {
    runner: RUNNERS[system],
    suite,
    files: first.build ? "" : [...new Set(files.map(({ file }) => file))].join(" "),
  };
}

/**
 * Runs what failed on each of `commits`, oldest first, on the forge: `{ waiting }`, how each ended by
 * its id, or `{ why }` when that cannot be said. The run is found again by its title.
 */
function search(env, red, commits, what) {
  const key = `${red.slice(0, 12)}-${env.OFS_TASK_ID || "hand"}`;
  const run = runsAt(suspectRunsPath).find((one) => one.display_title === `suspects ${key}`);
  const { searched } = readState();
  if (run === undefined) {
    if (searched !== undefined && !settled(searched))
      return wait("the forge was asked to look for the landing");
    if (searched !== undefined) return { why: "the forge did not start the search" };
    try {
      gh(HOST, startCall(SUSPECTS, env.LAND_BASE || "main", { key, commits: JSON.stringify(commits), ...what }), "");
    } catch (error) {
      return { why: `the search could not be started: ${refusal(error)}` };
    }
    writeState({ searched: now() });
    return wait(`what failed runs on ${commits.length} commits, to find the landing`);
  }
  if (run.status !== "completed") {
    if (Date.now() - Date.parse(searched ?? run.created_at) > SEARCH_MS)
      return { why: "the search did not end in its time" };
    return wait("looking for the landing that broke it");
  }
  const ended = new Map(
    jobsOf(run).map((job) => [/\(([0-9a-f]{40,64})\)/.exec(job.name)?.[1], job.conclusion]),
  );
  return { ended, url: run.html_url };
}

/**
 * The landing that broke it: the one from which on it fails, when it passes on every commit before.
 * `commits` begin with the tested commit before the red one, which holds none of the suspects.
 */
export function culpritOf(commits, ended) {
  const how = commits.map((commit) => {
    const said = ended.get(commit);
    if (said === "success") return "passes";
    return isFailed(said) && said !== "cancelled" ? "fails" : "unknown";
  });
  if (how[0] === "fails") return { why: "it fails on the tested commit before these landings too" };
  if (how.at(-1) === "passes") return { why: "it passes on the red commit when it runs by itself" };
  const at = how.indexOf("fails");
  const clean =
    at > 0 &&
    how.slice(0, at).every((one) => one === "passes") &&
    how.slice(at).every((one) => one === "fails");
  return clean ? { sha: commits[at] } : { why: "it does not fail from one landing on" };
}

const messageOf = (sha) => must(["log", "-1", "--format=%B", sha], "read a commit");

/** What git knows of a landing: its title, its files, and the task whose work it was. */
function describe(sha) {
  const text = messageOf(sha);
  const { title, task: named } = changeOf(sha, text);
  // Without the trailer the runner writes: "task t-..." or a task's branch in the text.
  const said = /\b(?:task |ofs\/(?:\S*-)?)(t-[a-z0-9]{6})(?![\w-])/;
  const task = named ?? said.exec(text)?.[1];
  const files = git(["diff", "--name-only", "-z", "--no-renames", `${sha}^1`, sha])
    .out.split("\0")
    .filter(Boolean);
  return {
    sha,
    title,
    files: files.slice(0, FILES),
    ...(task ? { task } : {}),
  };
}

/** The commits of main after `from`, up to the red one, oldest first; none when `from` is not known. */
function landedAfter(from, red) {
  if (from === undefined || !within(from, red)) return [];
  return must(["rev-list", "--reverse", "--first-parent", `${from}..${red}`], "read the history")
    .split("\n")
    .filter(Boolean);
}

/**
 * What landed since main was tested before the red run. `suspects` are all that can have brought the
 * failure: a run that could not say how the tests of a system are where something fails now is passed
 * over. `searched` is where the search looks: it begins at `before`, the newest run that ended, also
 * one of those. A commit that does not build fails every test there, so none is put between.
 */
function landedSince(about, failures) {
  const says = (run) => {
    if (passed(run)) return true;
    const failed = failuresOf(run);
    return !failures.some(({ system }) => hides(failed, system));
  };
  const line = runsAt(mainRunsPath)
    .filter(tested)
    .filter((run) => run.id < Number(about.id) && run.head_sha !== about.red);
  const before = line[0]?.head_sha;
  return {
    before,
    searched: landedAfter(before, about.red),
    suspects: landedAfter(line.find(says)?.head_sha, about.red),
  };
}

/**
 * The landing that brought the failure, when it can be told: `{ waiting }` or
 * `{ landing, without, why }`. `without` says that the failure was looked for on the commit `before`
 * and is not there. A single suspect needs no search, unless it may be taken back out.
 */
function landingOf(env, about, { before, searched, suspects }, failures, strict) {
  if (searched.length === 0) return { why: "no tested commit is known before the red one" };
  if (searched.length === 1 && !strict)
    return suspects.length === 1
      ? { landing: suspects[0] }
      : { why: "the run before could not say whether it failed there already" };
  const what = searchFor(failures);
  if (what === undefined) return { why: "no test that can run alone names the failure" };
  if (searched.length > SEARCHED) return { why: `${searched.length} landings are too many to search` };
  const commits = [before, ...searched];
  const found = search(env, about.red, commits, what);
  if (found.waiting !== undefined) return found;
  if (found.why !== undefined) return { why: found.why };
  const { sha, why } = culpritOf(commits, found.ended);
  return { landing: sha, without: sha !== undefined, why, search: found.url };
}

// ---- 4. The act ----

/** The tree of the revert of `sha` on `tip`, or `{ why }`. */
function revertTree(sha, tip) {
  const made = git(["merge-tree", "--write-tree", "--no-messages", `--merge-base=${sha}`, tip, `${sha}^1`]);
  if (!made.ok) return { why: "its revert does not apply to main as it is now" };
  const tree = made.out.split("\n")[0];
  if (tree === must(["rev-parse", `${tip}^{tree}`], "read main"))
    return { why: "nothing of it is left to take back" };
  return { tree };
}

/**
 * Puts the revert on the task's branch. A run after a stop finds the one it left. The branch was cut
 * from main and holds nothing of its own yet, so it moves forward to main's newest commit first.
 */
function leaveRevert(landing, tip, tree, why) {
  const left = git(["log", "-1", "--format=%B", "HEAD"]).out;
  if (left.includes(`This reverts commit ${landing.sha}.`) && !within("HEAD", tip))
    return must(["rev-parse", "HEAD"], "read the task's branch");
  const lines = [`Revert "${landing.title}"`, "", `This reverts commit ${landing.sha}.`, "", plain(why, 500)];
  // Never a `Task:` line: that one says the commit is the task's own work.
  if (landing.task) lines.push("", `Reverts-Task: ${landing.task}`);
  const named = git(["-c", "user.useConfigOnly=true", "var", "GIT_COMMITTER_IDENT"]).ok;
  const commit = must(
    [...(named ? [] : NOBODY), "commit-tree", tree, "-p", tip, "-F", "-"],
    "commit the revert",
    { input: `${lines.join("\n")}\n` },
  );
  const moved = git(["merge", "--ff-only", "--quiet", commit]);
  if (!moved.ok)
    throw new Error(
      `the revert cannot be put on the task's branch, which holds commits or changes that ${tip.slice(0, 12)} does not: cancel this task and revert ${landing.sha} by hand${gitSaid(moved)}`,
    );
  return commit;
}

/**
 * Brings the checkout's own record of main up to `tip`, as a fetch would. The runner reads from it
 * whether an ended task's work is in main: in a main from before the breakage a revert changes
 * nothing, so the task would count as landed while main is red.
 */
function recordTip(base, remote, tip) {
  const ref = `refs/remotes/${remote}/${base}`;
  const known = git(["rev-parse", "--verify", "--quiet", ref]);
  if (known.ok && known.out !== tip && within(known.out, tip)) git(["update-ref", ref, tip, known.out]);
}

/**
 * What an implementer has to do first when its branch does not hold main as it is broken. This script
 * does not move the branch: one that holds only main's commits would count as landed when the task
 * ends with nothing done.
 */
const startFrom = (base, tip) =>
  within(tip, "HEAD")
    ? {}
    : {
        start: `This branch does not hold ${base} as it is now. First run "git merge --no-ff --no-commit ${tip}" and leave the merge uncommitted, with the repair on top: the runtime commits both. The other changes it brings are ${base}'s, not this task's.`,
      };

const written = (failures) =>
  failures.slice(0, FAILURES).map(({ system, name, error }) => ({ system, name: plain(name, 300), error }));
const listOf = (failures) => failures.map(({ system, name }) => `${plain(name, 300)} (${system})`);

/** What the change that broke main gets: whether it is taken back out, and why. */
export function decide({ twice, weighty: heavy, landing, without, why }) {
  if (heavy.length === 0) return { result: "fix", reason: "the change stays and what failed is mended" };
  const but = (said) => ({ result: "fix", reason: `${heavy[0].why}, but the change is not taken back: ${said}` });
  if (!twice) return but("it did not fail twice on the same commit");
  if (landing === undefined || !without) return but(why ?? "the landing is not known");
  return { result: "revert", reason: `${heavy[0].why}, twice with ${landing.slice(0, 12)} and not without it` };
}

function settings(env) {
  const at = { base: env.LAND_BASE || "main", remote: env.LAND_REMOTE || "origin" };
  if (!git(["check-ref-format", "--branch", at.base]).ok || at.base.startsWith("-"))
    throw new Error(`LAND_BASE is ${plain(at.base, 60)}; it is the name of a branch`);
  if (!/^\w[\w.-]*$/.test(at.remote))
    throw new Error(`LAND_REMOTE is ${plain(at.remote, 60)}; it is the name of a remote`);
  // As a direct landing: each is a program git would start, and an agent can write it there.
  for (const scope of ["--local", "--worktree"])
    if (git(["config", scope, "--name-only", "--get-regexp", DRIVERS]).out !== "")
      throw new Error(
        "this checkout's git configuration sets a merge driver or a filter; mending does not run with one: remove it (git config --local --get-regexp '^(merge|filter)\\.'), then run ofs retry",
      );
  return at;
}

/** The newest tested commit of main after the red run, and whether it shows a failure gone. */
function newerThan(id) {
  const [newest] = runsAt(mainRunsPath).filter(tested);
  if (newest === undefined || newest.id <= Number(id)) return undefined;
  const now = passed(newest) ? [] : failuresOf(newest);
  return { commit: newest.head_sha, gone: (failure) => showsGone(now, failure) };
}

/**
 * What this repair mends: `{ mine, waited }`, or `{ waiting }` while another one has all of it. Once it
 * is at work it stays so until a repair of it has landed.
 */
function ownPart(env, failures, newer, tip) {
  const state = readState();
  if (state.works) {
    const named = new Set(state.failures.map(({ key }) => key));
    const mine = failures.filter(({ key }) => named.has(key));
    if (mine.length > 0) return { mine, waited: state.waited };
  }
  // After a wait the other repair may have mended some of it.
  const mine = state.waited?.length > 0 ? failures.filter((one) => !newer?.gone(one)) : failures;
  // Named before it looks: whoever looks next sees it.
  writeState({
    task: env.OFS_TASK_ID,
    failures: mine.map(({ key, system, file, name }) => ({ key, system, file, name })),
  });
  return { mine, ...share({ task: env.OFS_TASK_ID, state, keep: writeState, failures: mine, tip }) };
}

/** The waits for other repairs, for the outputs and for the end of a sentence. */
const waits = (waited) => (waited.length > 0 ? { waited } : {});
const behind = (waited) => (waited.length > 0 ? `; ${waitsText(waited)}` : "");

async function mend(env, at) {
  const about = subject(env);
  if (readState().began === undefined) writeState({ began: now(), task: env.OFS_TASK_ID });
  const again = onceMore(answer(HOST, [runPath(about.id)], ""));
  if (again.waiting !== undefined) return again;
  const { failures, twice, flaky, unsure } = again;
  const passes = flaky.length > 0 ? { flaky: listOf(flaky) } : {};
  if (failures.length === 0)
    return {
      result: "flaky",
      reason: plain(`flaky: it failed on ${about.red} and passed when the same commit was run again: ${namesOf(flaky, 600)}`, REASON),
      ...passes,
    };

  const tip = fetchTip(at.remote, at.base);
  if (tip === undefined) return wait(`${at.base} could not be fetched from ${at.remote}, asking again`);
  const since = landedSince(about, failures);
  const suspects = since.suspects.map((sha) => changeOf(sha, messageOf(sha)));
  const newer = newerThan(about.id);
  if (newer !== undefined && failures.every(newer.gone)) {
    const waited = mendedBy(readState(), newer.commit);
    const what = waited.length > 0 ? "mended without a change of its own" : "nothing is left to mend";
    return {
      result: "green",
      reason: plain(`main does not fail any more at ${newer.commit}: ${what}${behind(waited)}`, REASON),
      ...waits(waited),
      ...passes,
      suspects,
    };
  }

  if (!within(about.red, tip))
    throw new Error(`${at.base} does not hold ${about.red} any more; cancel this task`);
  const { waiting, mine, waited } = ownPart(env, failures, newer, tip);
  if (waiting !== undefined) return wait(waiting);
  const heavy = twice ? weighty(about.red, mine) : [];
  const found = landingOf(env, about, since, heavy.length > 0 ? heavy : mine, heavy.length > 0);
  if (found.waiting !== undefined) return found;

  let { result, reason } = decide({ twice, weighty: heavy, ...found });
  const landing = found.landing === undefined ? null : describe(found.landing);
  const facts = {
    red: about.red,
    tip,
    failed: twice ? "twice on the same commit" : (unsure ?? "something else failed the second time"),
    failures: written(mine),
    landing,
    found: found.why ?? (suspects.length === 1 ? "the only landing since the last tested commit" : "searched"),
    ...(found.search ? { search: found.search } : {}),
  };
  recordTip(at.base, at.remote, tip);
  let commit;
  if (result === "revert") {
    const revert = revertTree(landing.sha, tip);
    if (revert.tree === undefined) [result, reason] = ["fix", `${reason}, but ${revert.why}`];
    else commit = leaveRevert(landing, tip, revert.tree, `${reason}: ${namesOf(heavy, 300)}`);
  }
  const said = landing === null ? `; the landing is not known (${facts.found})` : `; it came with ${landing.sha.slice(0, 12)} "${landing.title}"`;
  return {
    result,
    reason: plain(`${reason}${said}${behind(waited)}`, REASON),
    ...(commit === undefined ? startFrom(at.base, tip) : { commit }),
    ...waits(waited),
    ...passes,
    suspects,
    facts,
  };
}

// ---- 5. After a repair landed ----

/**
 * Whether the repair that landed last helped, from the newest tested commit that holds it. When it did
 * not, another repair of the same tests that waited for this one tries first, and this one waits.
 */
function afterRepair(env, { base, remote }, state) {
  const { repairs, failures = [] } = state;
  const tip = fetchTip(remote, base);
  if (tip === undefined) return wait(`${base} could not be fetched from ${remote}, asking again`);
  const landed = repairs.at(-1);
  const run = runsAt(mainRunsPath).find((one) => tested(one) && within(landed, one.head_sha));
  if (run === undefined) return wait(`main has not been tested with the repair ${landed.slice(0, 12)} yet`);
  const known = new Set(failures.map(({ key }) => key));
  const failed = passed(run) ? [] : failuresOf(run);
  const left = failed.filter(({ key }) => known.has(key));
  if (left.length === 0 && !failures.every((failure) => showsGone(failed, failure)))
    return wait(`main at ${run.head_sha.slice(0, 12)} does not show whether the repair helped: ${namesOf(failed, 100)}`);
  if (left.length === 0) {
    const waited = mendedBy(state, run.head_sha);
    // One that waits has seen that its own repair did not help.
    const by = state.works === false ? "" : `the repair ${landed.slice(0, 12)} helped: `;
    const reason = plain(`${by}what failed is gone at ${run.head_sha}${behind(waited)}`, REASON);
    return { result: "helped", reason, ...waits(waited) };
  }
  const { waiting, waited } = share({ task: env.OFS_TASK_ID, state, keep: writeState, failures: left, tip });
  if (waiting !== undefined) return wait(waiting);
  const facts = { red: run.head_sha, tip, repairs, failures: written(left), run: run.html_url };
  const still = `still failing at ${run.head_sha.slice(0, 12)}: ${namesOf(left, 600)}${behind(waited)}`;
  const start = { ...startFrom(base, tip), ...waits(waited) };
  if (repairs.length < REPAIRS)
    return { result: "again", reason: plain(`the repair did not help; ${still}`, REASON), ...start, facts };
  return { result: "ask", reason: plain(`${repairs.length} repairs did not help; ${still}`, REASON), ...start, facts };
}

// ---- The runs ----

async function stage(env) {
  if (!env.OFS_OUTPUTS_FILE)
    throw new Error("OFS_OUTPUTS_FILE is not set; run this as the command of a command stage");
  const at = settings(env);
  const state = readState();
  let outcome;
  try {
    outcome = state.repairs?.length > 0 ? afterRepair(env, at, state) : await mend(env, at);
  } catch (error) {
    if (!unanswered(error)) throw error;
    outcome = wait(`the forge did not answer, asking again (${error.message})`);
  }
  if (outcome.waiting === undefined) {
    const { began } = readState();
    outcome.times = { began, decided: now() };
    writeState({ result: outcome.result });
    process.stdout.write(`mend: ${outcome.result}: ${outcome.reason}\n`);
  } else {
    process.stdout.write(`${outcome.waiting}\n`);
    process.exitCode = RETRY;
  }
  writeFileSync(env.OFS_OUTPUTS_FILE, JSON.stringify(outcome));
}

/** This task's landing. One that repairs main goes first and alone, and is looked at afterwards. */
async function land(env) {
  const mends = readState().result !== undefined;
  await landDirect(env, { mend: mends });
  if (!mends) return;
  let outcome = {};
  try {
    outcome = JSON.parse(readFileSync(env.OFS_OUTPUTS_FILE, "utf8"));
  } catch {
    // No outcome was written: the landing failed.
  }
  const { repairs = [] } = readState();
  if (outcome.result === "merged" && !repairs.includes(outcome.commit))
    writeState({ repairs: [...repairs, outcome.commit] });
}

/** The gate opens when two repairs did not help, and when what was decided cannot be read. */
function asks() {
  const { result } = readState();
  process.exitCode = result === undefined || result === "ask" ? 0 : 1;
}

/**
 * The `ship` gate stays closed (exit code 0) for one change only: the revert that the stage `mend`
 * decided on, as the runtime's own log has it, on the commit of main that the delivery took in, and
 * nothing else. Main may have moved since: the landing checks the revert on what is there then. No file
 * an agent can write is believed.
 */
function unasked(env, base, remote = "origin") {
  process.exitCode = 1;
  const log = ofs("log", env)
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const at = log.findLastIndex((event) => event.type === "output.accepted" && event.stage === "mend");
  const { result, facts } = log[at]?.payload.outputs ?? {};
  const sha = facts?.landing?.sha ?? "";
  // An implementer worked on it since, so it is another change.
  const worked = log.slice(at + 1).some(({ type, stage: name }) => type === "stage.started" && name === "implement");
  const tip = env.OFS_TASK_BASE ?? "";
  if (result !== "revert" || worked || ![sha, tip].every((id) => /^[0-9a-f]{40,64}$/.test(id))) return;
  const newest = fetchTip(remote, base);
  if (git(["status", "--porcelain"]).out !== "" || newest === undefined || !within(tip, newest)) return;
  if (!within(sha, tip) || !within(tip, "HEAD")) return;
  if (revertTree(sha, tip).tree !== must(["rev-parse", "HEAD^{tree}"], "read the task's branch")) return;
  process.exitCode = 0;
  process.stdout.write(`mend: nobody is asked: this is the revert of ${sha} and nothing else\n`);
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  const [mode = "mend", branch = "", remote] = process.argv.slice(2);
  // A commit is what its id says, whatever this checkout would put in its place.
  process.env.GIT_NO_REPLACE_OBJECTS = "1";
  try {
    if (mode === "mend") await stage(process.env);
    else if (mode === "land") await land(process.env);
    else if (mode === "asks") asks();
    else if (mode === "unasked") {
      if (branch === "") throw new Error("mend.mjs unasked needs the name of the target branch");
      unasked(process.env, branch, remote);
    } else throw new Error(`${plain(mode, 40)} is not one of asks, land and unasked`);
  } catch (error) {
    process.stderr.write(`mend: ${error.message}\n`);
    process.exitCode = 1;
  }
}
