// Lists the budgets of `guarantees.yaml` that broke on main, one JSON object per line, as a poll
// trigger's command does (docs/guarantees.md, "This repository's own factory"; docs/execution.md,
// "Poll triggers"). It is examples/guarantees/factory/landed/list.mjs for this repository: only
// budgets, so no measure at the commit before, and the measure holds the whole work pool.
//
// It goes through the commits that landed since the last look, oldest first, and has each one's
// own checker measure the budgets there. What it knows is one file under OFS_HOME, written after
// each commit:
//
// - `commit`: the last one it looked at;
// - `broken`: the breakages not mended since, each with the item made when it was first seen. A
//   look that measured lists all of them, any other one only those that no task was started for:
//   so a look or a runner that is stopped before the tasks were started loses nothing. The key of
//   an item starts one task, ever, so none is started twice;
// - `unsaid`: what could not be measured, until a poll's record holds it. The runtime keeps the
//   words of a poll only when it failed or listed nothing, and starts nothing from one that failed. So such a look says
//   it and exits 1, and the next one lists what is broken and measures nothing.
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const FACTORY = "ofs-runtime";
const AUTOMATION = "after-landing";
const REMOTE = "origin";
const BRANCH = "main";
/**
 * Makes a commit ready to be measured, at a weight of its own: the root's install builds `dist/`
 * too (`prepare`). It ends before the measure asks for the pool.
 */
const INSTALL =
  'ofs exec --weight 3 -- "npm ci --no-audit --no-fund --prefix app && npm ci --no-audit --no-fund"';
/** Runs beside nothing else that goes through the work pool, and holds it for this alone. */
const ALONE = "ofs exec --weight all -- node guarantees/check.mjs";
const MEASURE = `${ALONE} --json --kind budget`;

const FOLDER = join(process.env.OFS_HOME, AUTOMATION);
const STATE = join(FOLDER, `${FACTORY}.json`);
const TREE = join(FOLDER, `${FACTORY}-tree`);
const MAX_BUFFER = 256 * 1024 * 1024;
/** Longest ticket key the runtime takes, in characters. */
const TICKET_LIMIT = 64;

/** Asks the runtime's own CLI, which it puts first on the PATH of this command. */
function ofs(command) {
  const asked = `ofs ${command} --json`;
  const ran = spawnSync(asked, { shell: true, encoding: "utf8", maxBuffer: MAX_BUFFER });
  if (ran.status !== 0) throw new Error(`${asked} failed: ${ran.stderr}`);
  return JSON.parse(ran.stdout);
}

const gitIn = (folder) => (...args) =>
  execFileSync("git", args, {
    cwd: folder,
    encoding: "utf8",
    stdio: "pipe",
    maxBuffer: MAX_BUFFER,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  }).trim();

/** One line of at most 300 characters: a poll's record keeps the last 2,000 of what is said. */
const line = (text) => String(text).replace(/\s+/g, " ").trim().slice(0, 300);

function save(state) {
  mkdirSync(FOLDER, { recursive: true });
  writeFileSync(`${STATE}.new`, JSON.stringify(state, null, 2));
  renameSync(`${STATE}.new`, STATE);
}

/** This machine's checkout, as the newest completed tasks name it; undefined before the first. */
function checkoutOf(tasks) {
  const completed = tasks.filter(({ status }) => status === "completed");
  if (completed.length === 0) return undefined;
  for (const { id } of completed.slice(-5).toReversed()) {
    const checkout = ofs(`show ${id}`).repositories[0]?.checkout;
    if (checkout !== undefined && existsSync(checkout)) return checkout;
  }
  throw new Error("none of the newest completed tasks names a checkout that is there");
}

/** The commits that landed since `last`, oldest first; the newest one alone on the first look. */
function landedSince(last, tip, git, unsaid) {
  if (last === undefined) return [tip];
  try {
    git("merge-base", "--is-ancestor", last, tip);
  } catch {
    unsaid.push(line(`${BRANCH} does not hold ${last} any more: only its newest commit is looked at`));
    return [tip];
  }
  const commits = git("rev-list", "--reverse", "--first-parent", `${last}..${tip}`);
  return commits === "" ? [] : commits.split("\n");
}

function removeTree(git) {
  try {
    git("worktree", "remove", "--force", "--force", TREE);
  } catch {
    // There is none, or git does not know it.
  }
  rmSync(TREE, { recursive: true, force: true, maxRetries: 5 });
}

/** What the commit's own checker says of its budgets: `{ findings, errors }`. */
function measure(commit, git) {
  // One that a stopped look left is in the way.
  removeTree(git);
  const options = { cwd: TREE, encoding: "utf8", shell: true, maxBuffer: MAX_BUFFER };
  try {
    // The repository's hooks are for a person's checkout. Forced twice: git may still know, and
    // hold locked, a worktree whose making was stopped.
    const noHooks = `core.hooksPath=${join(FOLDER, "no-hooks")}`;
    git("-c", noHooks, "worktree", "add", "--force", "--force", "--detach", "--quiet", TREE, commit);
    const installed = spawnSync(INSTALL, options);
    if (installed.status !== 0)
      throw new Error(`its install or build failed: ${String(installed.stderr).trim().slice(-200)}`);
    const { stdout, stderr } = spawnSync(MEASURE, options);
    if (!stdout) throw new Error(`the checker gave no answer. ${stderr}`);
    return JSON.parse(stdout);
  } catch (error) {
    return { findings: [], errors: [error.message] };
  } finally {
    removeTree(git);
  }
}

/**
 * The task whose work the commit brought: the one that the message of the commit, or of a commit
 * it merged, names as the runtime writes it. A revert only quotes the message it takes back.
 */
function taskOf(commit, tasks, git) {
  const text = git("log", "--format=%B%x00", `${commit}^..${commit}`)
    .split("\0")
    .map((message) => message.trim())
    .filter((message) => !message.startsWith('Revert "'))
    .join("\n");
  const named = [
    ...text.matchAll(/^(?:ofs-)?task: (t-[a-z0-9]+)\s*$/gim),
    ...text.matchAll(/\(task (t-[a-z0-9]+)\)/g),
  ].map(([, id]) => id);
  return named.find((id) => tasks.some((task) => task.id === id));
}

/**
 * The item of a broken budget: its key is the guarantee and the commit it was seen broken at. The
 * stage `broken` of the blueprint reads the guarantee from there (broken.mjs).
 */
function itemOf({ id, says, message, measured, limit, unit }, commit, tasks, git) {
  const task = taskOf(commit, tasks, git);
  const check = `npm run build && ${ALONE} --only ${id}`;
  return {
    key: `${id}@${commit}`,
    ticket: `X-keep-${id}`.slice(0, TICKET_LIMIT),
    request: [
      `The guarantee \`${id}\` is broken on ${BRANCH}: ${says}`,
      message,
      [
        `Measured: ${measured} ${unit}`,
        `Limit: ${limit} ${unit}`,
        `First seen at the commit: ${commit}, "${git("log", "-1", "--format=%s", commit)}"`,
        `Landed by: ${task === undefined ? "no task of this factory that its message names" : `task ${task}`}`,
      ].join("\n"),
      `\`${check}\` checks it again. Keep what the change was for, and loosen no limit. When the guarantee is kept before you changed anything, change nothing and say so with the number.`,
    ].join("\n\n"),
    criteria: [
      `Given ${BRANCH} with this change, when \`${check}\` runs, then the guarantee is kept, with its limit no looser than before.`,
    ],
  };
}

/** The breakages there are at a commit, from those known before it and its findings. */
function brokenAt(known, findings, itemFor) {
  return findings.flatMap((finding) => {
    const still = known.filter(({ id }) => id === finding.id);
    // One that could not be measured is neither mended nor newly broken.
    if (finding.status === "error") return still;
    if (finding.status !== "broken") return [];
    return still.length > 0 ? still : [{ id: finding.id, item: itemFor(finding) }];
  });
}

/** Measures what landed since the last look and keeps what it found; whether there was any. */
function look(state, tasks) {
  const checkout = checkoutOf(tasks);
  if (checkout === undefined) return false;
  const git = gitIn(checkout);
  const ref = `refs/remotes/${REMOTE}/${BRANCH}`;
  git("fetch", "--quiet", "--no-tags", REMOTE, `+refs/heads/${BRANCH}:${ref}`);
  const tip = git("rev-parse", "--verify", `${ref}^{commit}`);
  const commits = landedSince(state.commit, tip, git, state.unsaid);
  for (const commit of commits) {
    const { findings, errors } = measure(commit, git);
    for (const error of errors)
      state.unsaid.push(line(`${commit} could not be measured: ${error}`));
    // A checker that ran nothing says nothing of what was broken before.
    if (errors.length === 0) {
      for (const { id, status, message } of findings)
        if (status === "error")
          state.unsaid.push(line(`${commit}: ${id} could not be measured: ${message}`));
      state.broken = brokenAt(state.broken, findings, (finding) =>
        itemOf(finding, commit, tasks, git),
      );
    }
    state.commit = commit;
    save(state);
  }
  return commits.length > 0;
}

const state = existsSync(STATE)
  ? JSON.parse(readFileSync(STATE, "utf8"))
  : { broken: [], unsaid: [] };
const tasks = ofs(`tasks --factory ${FACTORY}`);
let measured = false;
if (state.unsaid.length === 0) measured = look(state, tasks);
else {
  const { polls } = ofs(`triggers ${AUTOMATION} --factory ${FACTORY}`);
  const said = polls.map(({ output }) => output ?? "").join("\n");
  state.unsaid = state.unsaid.filter((text) => !said.includes(text));
  save(state);
}
if (state.unsaid.length > 0) {
  process.stderr.write(`${state.unsaid.join("\n")}\n`);
  process.exitCode = 1;
} else {
  const started = new Set(
    tasks
      .filter(({ trigger }) => trigger?.automation === AUTOMATION)
      .map(({ trigger }) => trigger.key),
  );
  for (const { item } of state.broken)
    if (measured || !started.has(item.key)) process.stdout.write(`${JSON.stringify(item)}\n`);
}
