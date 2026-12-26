// Picks the changes a task's request names from a long-lived branch onto the task's own branch.
//
//   node pick.mjs          the command of the stage `pick`; writes one of these to OFS_OUTPUTS_FILE
//                            { "result": "picked", "lines": "- <commit> <title> ...", "from" }
//                            { "result": "conflict", "commit", "title", "files", "from" }
//                            { "result": "nothing", "lines", "from" }   nothing was left to take
//   node pick.mjs mended   a check of the stage `mend`: finishes the pick that stopped
//   node pick.mjs named    a check of the stage `deliver`: its description holds every line
//
// The request holds a line "Take <tasks or commits> from <branch>". A commit is found by its id, a
// task by the line `ofs-task: <id>` of its commit. What is picked already is read from the task's
// branch: each pick says "(cherry picked from commit <id>)", and one that an agent mended
// "Conflict-mended-by: task <id>" too. So a run that was stopped is simply run again.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

/** One pull request names each of its changes, and the description has room for this many. */
const MOST = 12;
const TITLE = 50;
const task = process.env.OFS_TASK_ID ?? "";
const base = process.env.OFS_TASK_BASE ?? "";
const MENDED = `Conflict-mended-by: task ${task}`;

function git(args, input) {
  const run = spawnSync(
    "git",
    ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args],
    {
      encoding: "utf8",
      input,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_EDITOR: "true" },
    },
  );
  return { ok: run.status === 0, out: (run.stdout ?? "").trim(), err: (run.stderr ?? "").trim() };
}

function must(args, input) {
  const run = git(args, input);
  if (!run.ok) throw new Error(`git ${args.join(" ")} failed: ${run.err.split("\n")[0]}`);
  return run.out;
}

/** What `ofs <command> <this task> --json` prints. */
function ofs(command) {
  const run = spawnSync(`ofs ${command} ${task} --json`, {
    shell: true,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (run.status !== 0) throw new Error(`ofs ${command} failed: ${run.stderr}`);
  return run.stdout.trim();
}

const lines = (text) => text.split("\n").filter(Boolean);
const messageOf = (commit) => must(["log", "-1", "--format=%B", commit]);
const stoppedAt = () => git(["rev-parse", "--verify", "--quiet", "CHERRY_PICK_HEAD"]).out;
/**
 * In this worktree's git folder: the commit whose pick stopped, the files that conflicted with what
 * they held then, and what git had staged beside them.
 */
const noteFile = () => must(["rev-parse", "--git-path", "ofs-pick-stopped.json"]);
/** Who commits in a checkout that names nobody, as the runtime's own commits. */
const committer = () =>
  git(["-c", "user.useConfigOnly=true", "var", "GIT_COMMITTER_IDENT"]).ok
    ? []
    : ["-c", "user.name=ofs-runtime", "-c", "user.email=ofs-runtime@localhost"];

/** The task's own picks by the commit each was taken from, with what became of it. */
function picks() {
  const made = new Map();
  for (const commit of lines(must(["rev-list", "--reverse", `${base}..HEAD`]))) {
    const message = messageOf(commit);
    // The last one: a change can have been picked before, from another branch.
    const from = [...message.matchAll(/^\(cherry picked from commit ([0-9a-f]+)\)$/gm)].at(-1)?.[1];
    if (from === undefined) continue;
    const empty = git(["diff", "--quiet", `${commit}^`, commit]).ok;
    made.set(from, { commit, empty, mended: message.split("\n").includes(MENDED) });
  }
  return made;
}

/** The commits of `from` that the default branch lacks and that name the task `id`. */
const ofTask = (id, range) =>
  lines(
    must(["log", "--format=%H", "-i", "-E", `--grep=^(ofs-task|task): ${id}[[:space:]]*$`, range]),
  );

function oneCommit(word) {
  const commit = git(["rev-parse", "--verify", "--quiet", `${word}^{commit}`]);
  if (!commit.ok) throw new Error(`there is no commit ${word}, or more than one that begins so`);
  if (git(["rev-parse", "--verify", "--quiet", `${commit.out}^2`]).ok)
    throw new Error(`${word} is a merge; name the commits it brought instead`);
  return commit.out;
}

/** The commits the request names, in the order they have on the branch, and that branch. */
function asked(request) {
  const said = /^\s*take\s+(.+?)\s+from\s+(\S+?)[.\s]*$/im.exec(request);
  const words = (said?.[1] ?? "").split(/[\s,]+/).filter((word) => word !== "" && word !== "and");
  const wrong = words.find((word) => !/^(?:t-[a-z0-9]+|[0-9a-f]{7,64})$/.test(word));
  if (words.length === 0 || wrong !== undefined) {
    const what = wrong === undefined ? "the request names no changes" : `"${wrong}" is no task and no commit`;
    throw new Error(`${what}; write a line such as: Take t-k3m9qa and 1a2b3c4 from epic/gifts`);
  }
  const from = said[2];
  if (from.startsWith("-") || !git(["check-ref-format", "--branch", from]).ok)
    throw new Error(`"${from}" is no name of a branch`);
  must(["fetch", "--quiet", "--no-tags", "--refmap=", "origin", `refs/heads/${from}`]);
  const range = `${base}..${must(["rev-parse", "FETCH_HEAD^{commit}"])}`;
  const there = lines(must(["rev-list", "--reverse", "--topo-order", range]));
  const wanted = new Set();
  for (const word of words) {
    const found = word.startsWith("t-") ? ofTask(word, range) : [oneCommit(word)];
    if (found.length === 0 || !found.every((commit) => there.includes(commit)))
      throw new Error(`${from} holds no commit of ${word} that the default branch lacks`);
    for (const commit of found) wanted.add(commit);
  }
  if (wanted.size > MOST)
    throw new Error(`${wanted.size} changes are too many for one pull request; name ${MOST} at most`);
  return { from, commits: there.filter((commit) => wanted.has(commit)) };
}

function titleOf(commit) {
  const title = must(["log", "-1", "--format=%s", commit]).replace(/[\p{Cc}\p{Cf}\s]+/gu, " ");
  return title.length > TITLE ? `${title.slice(0, TITLE - 1)}…` : title;
}

/** One change as the pull request names it. */
function lineOf(commit, made) {
  const id = /^(?:ofs-task|task): (t-[a-z0-9]+)\s*$/im.exec(messageOf(commit))?.[1];
  const name = `- ${commit.slice(0, 9)} ${titleOf(commit)}${id ? ` (${id})` : ""}`;
  if (made === undefined) return `${name} — left out: already there`;
  if (!made.mended) return name;
  return `${name} — conflicted, ${made.empty ? "nothing of it was left to take" : "mended by an agent"}`;
}

/** Picks one commit. The files that conflict, or nothing when it is picked or was there already. */
function conflictsOf(commit) {
  const run = git([...committer(), "cherry-pick", "-x", commit]);
  if (run.ok) return undefined;
  const why = `git could not pick ${commit}: ${run.err.split("\n")[0]}`;
  if (stoppedAt() !== commit) throw new Error(why);
  const files = unmerged();
  if (files.length > 0) return files;
  if (!git(["diff", "--quiet", "HEAD"]).ok) throw new Error(why);
  must(["cherry-pick", "--skip"]);
  return undefined;
}

function pick() {
  const { from, commits } = asked(JSON.parse(ofs("show")).request);
  // Left by a run of this command that was stopped: a pick that was mended is a commit by now.
  if (stoppedAt() !== "") must(["cherry-pick", "--abort"]);
  const before = picks();
  for (const commit of commits) {
    const files = before.has(commit) ? undefined : conflictsOf(commit);
    if (files === undefined) continue;
    const contents = Object.fromEntries(files.map((file) => [file, contentOf(file)]));
    const beside = stagedBeside(files, "HEAD");
    writeFileSync(noteFile(), JSON.stringify({ commit, files, contents, beside }));
    return { result: "conflict", commit, title: titleOf(commit), files, from };
  }
  const made = picks();
  return {
    result: [...made.values()].some(({ empty }) => !empty) ? "picked" : "nothing",
    lines: commits.map((commit) => lineOf(commit, made.get(commit))).join("\n"),
    from,
  };
}

/** What a file holds now, to tell whether it was touched; nothing when it is not there. */
const contentOf = (file) =>
  existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex") : null;

const unmerged = () =>
  must(["diff", "--name-only", "-z", "--diff-filter=U"]).split("\0").filter(Boolean);

/** What is staged on top of `parent` beside `files`: each path with its modes and contents. */
function stagedBeside(files, parent) {
  const raw = must(["diff", "--cached", "--raw", "--no-renames", "--no-abbrev", "-z", parent]);
  const words = raw.split("\0").filter(Boolean);
  const staged = {};
  for (let at = 0; at + 1 < words.length; at += 2)
    if (!files.includes(words[at + 1])) staged[words[at + 1]] = words[at];
  return staged;
}

/** The paths that are changed and not staged, or that git does not know. */
const leftOver = () => [
  ...must(["diff", "--name-only", "-z"]).split("\0"),
  ...must(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0"),
];

/**
 * Finishes the pick an agent mended, with the files that conflicted and no other. A second run finds
 * it finished.
 */
function mended() {
  const { commit, files, contents, beside } = JSON.parse(readFileSync(noteFile(), "utf8"));
  const made = picks().get(commit);
  if (made?.mended) return;
  const marked = files.filter(
    (file) => existsSync(file) && /^(?:<{7}|>{7}) /m.test(readFileSync(file, "latin1")),
  );
  if (marked.length > 0)
    throw new Error(`these files still hold conflict markers: ${marked.join(", ")}`);
  // Git leaves no markers in a binary file, or in one that a side deleted.
  const untouched = unmerged().filter((file) => contentOf(file) === contents[file]);
  if (untouched.length > 0)
    throw new Error(
      `not mended, these files are as the conflict left them: ${untouched.join(", ")}. If one is right as it is, say so with "git add" (or "git rm" when it has to go)`,
    );
  const stopped = stoppedAt() === commit;
  // The agent may have finished it against its instructions: then only the line is missing.
  if (!stopped && made?.commit !== must(["rev-parse", "HEAD"]))
    throw new Error(
      `the stopped pick is gone: run "git cherry-pick -x ${commit}", mend the files again and leave them uncommitted`,
    );
  must(["update-index", "--add", "--remove", "--", ...files]);
  const staged = stagedBeside(files, stopped ? "HEAD" : "HEAD^");
  const strays = new Set(leftOver().filter(Boolean));
  for (const file of Object.keys({ ...beside, ...staged }))
    if (staged[file] !== beside[file]) strays.add(file);
  if (strays.size > 0)
    throw new Error(
      `only the files that conflicted may change (${files.join(", ")}); undo, also in the index, what you did to: ${[...strays].join(", ")}`,
    );
  const message = stopped
    ? `${messageOf(commit)}\n\n(cherry picked from commit ${commit})`
    : messageOf("HEAD");
  const how = stopped ? [] : ["--amend"];
  must(
    [...committer(), "commit", "--quiet", "--allow-empty", "--cleanup=verbatim", ...how, "-F", "-"],
    `${message}\n${MENDED}\n`,
  );
}

/** Whether the description the agent wrote holds every line of `pick`; the task's log has both. */
function named() {
  const log = lines(ofs("log")).map((line) => JSON.parse(line));
  const picked = log.findLast((e) => e.type === "output.accepted" && e.stage === "pick");
  const checked = log.findLast(
    (e) => e.type === "step.committed" && e.payload.position?.phase?.kind === "checks",
  );
  const said = checked.payload.position.phase.outputs.approach.split("\n").map((l) => l.trim());
  const missing = lines(picked.payload.outputs.lines).filter((line) => !said.includes(line));
  if (missing.length > 0)
    throw new Error(`the approach has to hold these lines, word for word:\n${missing.join("\n")}`);
}

try {
  if (task === "" || base === "")
    throw new Error("OFS_TASK_ID or OFS_TASK_BASE is not set; run this as a command of the factory");
  if (process.argv[2] === "mended") mended();
  else if (process.argv[2] === "named") named();
  else writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify(pick()));
} catch (error) {
  process.stderr.write(`pick: ${error.message}\n`);
  process.exitCode = 1;
}
