// Lists the guarantees that broke on the target branch, one JSON object per line, as a poll
// trigger's command does (docs/guarantees.md, "After a landing"; docs/execution.md, "Poll
// triggers").
//
// It goes through the commits that landed since the last look, oldest first, and runs the
// application's own checker on each, with the commit before as the base. What it knows is one
// file under OFS_HOME, written after each commit:
//
// - `commit`: the last one it looked at;
// - `broken`: the breakages not mended since, each with the item made when it was first seen.
//   Every look that lists gives all of them again, and the key of an item starts one task, ever.
//   So a look or a runner that is stopped before the tasks were started loses nothing, and
//   starts none twice;
// - `unsaid`: what could not be measured, until a poll's record holds it. The runtime keeps the
//   words of a poll only when it failed or listed nothing, and starts nothing from one that failed. So such a look says
//   it and exits 1, and the next one lists what is broken and measures nothing.
import { execFileSync, execSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

// What a factory that copies this changes.
const FACTORY = "guarantee-factory";
const AUTOMATION = "after-landing";
const REMOTE = "origin";
const BRANCH = "main";
/** Makes the application ready to be measured in a new worktree. */
const install = (tree) => {
  if (existsSync(join(tree, "package-lock.json")))
    execSync("npm ci --no-audit --no-fund", { cwd: tree, stdio: "pipe", maxBuffer: MAX_BUFFER });
};

const FOLDER = join(process.env.OFS_HOME, AUTOMATION);
const STATE = join(FOLDER, `${FACTORY}.json`);
const TREE = join(FOLDER, `${FACTORY}-tree`);
const MAX_BUFFER = 256 * 1024 * 1024;

/** Asks the runtime's own CLI, which it puts first on the PATH of this command. */
const ofs = (command) =>
  JSON.parse(
    execSync(`ofs ${command} --json`, { encoding: "utf8", stdio: "pipe", maxBuffer: MAX_BUFFER }),
  );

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

/** What the application's checker says of a commit: `{ findings, errors }`. */
function measure(commit, git) {
  // One that a stopped look left is in the way.
  removeTree(git);
  try {
    // The repository's hooks are for a person's checkout. Forced twice: git may still know, and
    // hold locked, a worktree whose making was stopped.
    const noHooks = `core.hooksPath=${join(FOLDER, "no-hooks")}`;
    git("-c", noHooks, "worktree", "add", "--force", "--force", "--detach", "--quiet", TREE, commit);
    install(TREE);
    const { stdout, stderr } = spawnSync(
      process.execPath,
      ["guarantees/check.mjs", "--json", "--base", `${commit}^`],
      { cwd: TREE, encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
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
 * The item of a broken guarantee: its key is the guarantee and the commit it was seen broken at.
 * The stage `broken` of the blueprint reads both from there, to hold the mend against the commit
 * before that one.
 */
function itemOf(finding, commit, tasks, git) {
  const { id, says, message, before, beforeReason, measured, limit, pin, unit } = finding;
  const task = taskOf(commit, tasks, git);
  // Without a base a guarantee with `pin: base` cannot be checked, and with a later one, which has
  // the worse number already, it reads as kept.
  const check = `node guarantees/check.mjs --only ${id} --base ${git("rev-parse", `${commit}^`)}`;
  return {
    key: `${id}@${commit}`,
    request: [
      `The guarantee \`${id}\` is broken on ${BRANCH}: ${says}`,
      message,
      [
        `Before: ${before === null ? `no number. ${beforeReason}` : `${before} ${unit}`}`,
        `Now: ${measured} ${unit}`,
        `Limit: ${limit === undefined ? `${pin} ${unit}, its pin` : `${limit} ${unit}`}`,
        `First seen at the commit: ${commit}, "${git("log", "-1", "--format=%s", commit)}"`,
        `Landed by: ${task === undefined ? "no task of this factory that its message names" : `task ${task}`}`,
      ].join("\n"),
      `\`${check}\` checks it again. Keep what the change was for, and loosen no limit and no pin.`,
    ].join("\n\n"),
    criteria: [
      `Given ${BRANCH} with this change, when \`${check}\` runs, then the guarantee is kept, with its limit or pin no looser than before.`,
    ],
  };
}

/** Whether the guarantee has `pin: base`: a finding says so nowhere but in its message. */
const ofBase = ({ message }) => message.includes(" at the base");

/**
 * Whether a breakage seen before is still there, by the finding of a later commit. A guarantee with
 * a limit or pin of its own is broken until it is kept. One with `pin: base` is held against the
 * commit before, which may be the one that broke it, so its breakage stays until the number is
 * back at the pin it broke.
 */
function isStill(known, finding) {
  if (known.id !== finding.id) return false;
  if (finding.status === "error") return true;
  if (!ofBase(finding)) return finding.status === "broken";
  return (finding.measured - known.pin) * (known.measured - known.pin) > 0;
}

/** The breakages there are at a commit, from those known before it and its findings. */
function brokenAt(known, findings, itemFor) {
  return findings.flatMap((finding) => {
    const { id, status, pin, measured } = finding;
    const still = known.filter((one) => isStill(one, finding));
    // Worse than at the commit before is a breakage of its own, whatever was known.
    return status === "broken" && (still.length === 0 || ofBase(finding))
      ? [...still, { id, pin, measured, item: itemFor(finding) }]
      : still;
  });
}

/** Looks at what landed since the last look, and keeps what it found after each commit. */
function look(state) {
  const tasks = ofs(`tasks --factory ${FACTORY}`);
  const checkout = checkoutOf(tasks);
  if (checkout === undefined) return;
  const git = gitIn(checkout);
  const ref = `refs/remotes/${REMOTE}/${BRANCH}`;
  git("fetch", "--quiet", "--no-tags", REMOTE, `+refs/heads/${BRANCH}:${ref}`);
  const tip = git("rev-parse", "--verify", `${ref}^{commit}`);
  for (const commit of landedSince(state.commit, tip, git, state.unsaid)) {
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
}

const state = existsSync(STATE)
  ? JSON.parse(readFileSync(STATE, "utf8"))
  : { broken: [], unsaid: [] };
if (state.unsaid.length === 0) look(state);
else {
  const { polls } = ofs(`triggers ${AUTOMATION} --factory ${FACTORY}`);
  const said = polls.map(({ output }) => output ?? "").join("\n");
  state.unsaid = state.unsaid.filter((text) => !said.includes(text));
  save(state);
}
if (state.unsaid.length > 0) {
  process.stderr.write(`${state.unsaid.join("\n")}\n`);
  process.exitCode = 1;
} else
  for (const { item } of state.broken)
    process.stdout.write(`${JSON.stringify(item)}\n`);
