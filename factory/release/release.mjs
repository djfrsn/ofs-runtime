// Releases the commit this worktree is on (docs/releasing.md). The command of the stage `release`;
// another release system takes its place in one line of factory.yaml.
//
//   node release.mjs                    the next number
//   node release.mjs --number 1.0.0     this number: a person's, for the first one
//
// The version is written in files, so the tag stands on a commit of its own: its parent is the tested
// commit, and it changes the version and nothing else, which is checked before there is a tag. No branch
// gets that commit. The notes are the text of the tag; the GitHub release and the file are copies of it.
//
// The one step that makes a release is the push of the tag, and the remote takes a tag whole or not at
// all. Before it nothing is anywhere but in unnamed objects of this repository. After it a run finds the
// tag of its commit, makes no other, and makes what is still missing: the release page. So a run may be
// cut off anywhere and run again.
//
// Outputs: { "result": "released", "version", "commit", "page" }, or { "result": "nothing", "reason" }
// when a newer release holds the commit. Exit code 75: the remote or the forge did not take or answer
// something, run it again later. 1: a person has to look, with the reason on standard error.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gh } from "../land/queue.mjs";
import { readEntries } from "./plans.mjs";
import { asStage, git, gitAsk, gitRun, Later, plain, readRemote, REMOTE, whyNot } from "./tested.mjs";

const HOST = "github.com";
/** Where a change says what people have to do: a file of its own, in the change. */
const TO_DO = "docs/upgrading/";
/** Where the notes are written, from the top of the worktree; git ignores the folder. */
export const NOTES = "test-output/release-notes.md";
const ENTRY = "Plan-Entry: ";

/** Every line that holds the version: the file, and what stands before the version and is it. */
export const PLACES = [
  ["package.json", /(^ {2}"version": ")([^"]+)/m],
  ["package-lock.json", /(^ {2}"version": ")([^"]+)/m],
  // The package itself in its lock file; others there may have the same version.
  ["package-lock.json", /(^ {4}"": \{\n {6}"name": "[^"]*",\n {6}"version": ")([^"]+)/m],
  ["plugin/.claude-plugin/plugin.json", /(^ {2}"version": ")([^"]+)/m],
  ["src/harness/acp-client.ts", /(clientInfo: \{ name: "ofs-runtime", version: ")([^"]+)/],
  ["README.md", /(^\*\*Status:\*\* v)(\d+\.\d+\.\d+)/m],
];

/** The text of a file with another version in the lines above. */
export function withVersion(path, text, version) {
  return PLACES.filter(([file]) => file === path).reduce((now, [, place]) => {
    if (!place.test(now)) throw new Error(`${path} has no version where the release writes it`);
    return now.replace(place, (_, before) => before + version);
  }, text);
}

/** The commit of a release: `commit` with the version, as its only child of that kind. */
function commitWith(cwd, commit, version) {
  const folder = mkdtempSync(join(tmpdir(), "ofs-release-"));
  const env = { GIT_INDEX_FILE: join(folder, "index") };
  try {
    git(cwd, ["read-tree", commit], { env });
    for (const path of new Set(PLACES.map(([file]) => file))) {
      const [mode] = git(cwd, ["ls-tree", commit, "--", path]).split(" ");
      if (!mode) throw new Error(`${commit} has no ${path}`);
      const input = withVersion(path, git(cwd, ["cat-file", "blob", `${commit}:${path}`]), version);
      const id = git(cwd, ["hash-object", "-w", "--stdin"], { input }).trim();
      git(cwd, ["update-index", "--cacheinfo", `${mode},${id},${path}`], { env });
    }
    const tree = git(cwd, ["write-tree"], { env }).trim();
    const message = `Release v${version}\n\nThe version of ${commit}, and nothing else.`;
    return git(cwd, ["commit-tree", tree, "-p", commit, "-m", message]).trim();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * Throws unless `released` is a child of `commit` that differs in the version alone. It reads the two
 * commits and knows nothing of how the second was made.
 */
export function checkOnlyVersion(cwd, commit, released, version) {
  const refuse = (why) => {
    throw new Error(`nothing is tagged: the commit of v${version} ${why}`);
  };
  const line = git(cwd, ["rev-list", "--parents", "-n", "1", released]).trim();
  if (line !== `${released} ${commit}`) refuse(`does not stand on ${commit} alone`);
  const files = new Set(PLACES.map(([file]) => file));
  const changes = git(cwd, ["diff-tree", "-r", "-z", "--no-renames", commit, released]).split("\0");
  for (let at = 0; at + 1 < changes.length; at += 2) {
    const path = changes[at + 1];
    const [before, after, , , how] = changes[at].slice(1).split(" ");
    if (how !== "M" || before !== after || !files.has(path)) refuse(`changes ${path}`);
    const linesAt = (one) => git(cwd, ["cat-file", "blob", `${one}:${path}`]).split("\n");
    const [old, now] = [linesAt(commit), linesAt(released)];
    const same = (text, index) =>
      text === now[index] ||
      text.replace(/\d+\.\d+\.\d+/, version) === now[index];
    const changed = old.filter((text, index) => text !== now[index]).length;
    const most = PLACES.filter(([file]) => file === path).length;
    if (old.length !== now.length || !old.every(same) || changed > most)
      refuse(`changes more than the version in ${path}`);
  }
}

/** What each commit after `from` up to `to` brought: its title, pull request and ticket, oldest first. */
function changesIn(cwd, from, to) {
  const log = git(cwd, ["log", "--first-parent", "--reverse", "--format=%B%x00", `${from}..${to}`]);
  return log
    .split("\0")
    .map((message) => message.trim())
    .filter(Boolean)
    .map((message) => {
      const [subject, ...body] = message.split("\n");
      const merged = /^Merge pull request #(\d+) /.exec(subject);
      const title = (merged && body.find((line) => line.trim() !== "")) || subject;
      return {
        // A squashed commit names its pull request itself.
        title: merged ? `${plain(title)} (#${merged[1]})` : plain(title),
        ticket: /^Ticket: (\S+)\s*$/m.exec(message)?.[1],
      };
    });
}

/** What the changes between two commits ask of people: the text of each file they added. */
function toDoIn(cwd, from, to) {
  const added = ["diff", "--name-only", "-z", "-M", "--diff-filter=A", from, to, "--", TO_DO];
  return git(cwd, added)
    .split("\0")
    .filter((path) => path.endsWith(".md"))
    .map((path) => {
      const text = git(cwd, ["cat-file", "blob", `${to}:${path}`]).trim();
      if (text === "") throw new Error(`${path} is empty: it has to say what people do`);
      return text;
    });
}

const item = (text) => `- ${text.split(/\r?\n/).join("\n  ")}`;

function notesOf({ commit, changes, toDo, entries, titles }) {
  const isNew = ({ ticket }) => ticket !== undefined && titles.has(ticket);
  const planned = changes.filter(isNew).map((change) => {
    const [number = ""] = / \(#\d+\)$/.exec(change.title) ?? [];
    return `${plain(titles.get(change.ticket))}${number}`;
  });
  const others = changes.filter((change) => !isNew(change)).map(({ title }) => title);
  const goals = entries.map(({ goal }) => `Finished: ${plain(goal)}`);
  const sections = [
    ["What is new", [...goals, ...planned]],
    ["What changed", others],
    ["What to do", toDo],
  ].map(([title, items]) => {
    const text = items.length > 0 ? items.map(item).join("\n") : "Nothing.";
    return `## ${title}\n\n${text}`;
  });
  const facts = [`Tested-Commit: ${commit}`, ...entries.map(({ id }) => `${ENTRY}${id}`)];
  return [...sections, facts.join("\n")].join("\n\n");
}

/** The entries of the plan files that a release was counted for before, from the text of the tags. */
function countedIn(cwd, releases) {
  const input = releases.map(({ tag }) => `${tag}\n`).join("");
  const texts = git(cwd, ["cat-file", "--batch"], { input }).split("\n");
  const found = texts.filter((line) => line.startsWith(ENTRY));
  return new Set(found.map((line) => line.slice(ENTRY.length)));
}

function numberAfter([first, middle, last], raise) {
  return raise ? [first, middle + 1, 0] : [first, middle, last + 1];
}

/** The number a person gave, or an error when it is not above the last one. */
function givenNumber(text, last) {
  const found = /^(\d+)\.(\d+)\.(\d+)$/.exec(text)?.slice(1).map(Number);
  const at = found?.findIndex((part, index) => part !== last[index]) ?? -1;
  if (at === -1 || found[at] < last[at])
    throw new Error(`${text} is no version above ${last.join(".")}`);
  return found;
}

/** Makes the release of `commit` and puts its tag on the remote; the text of the tag. */
async function tagNew(cwd, remote, commit, { number, reader }) {
  const last = remote.releases.at(-1);
  if (last === undefined)
    throw new Error(`${REMOTE} has no tag v<number>.<number>.<number> to count from: a person makes the first`);
  const { met, titles, unread } = await readEntries(cwd, remote, commit, reader);
  for (const file of unread) process.stderr.write(`the plan ${plain(file)} cannot be read\n`);
  const counted = countedIn(cwd, remote.releases);
  const entries = met.filter(({ id }) => !counted.has(id));
  const toDo = toDoIn(cwd, last.base, commit);
  const next =
    number === undefined
      ? numberAfter(last.version, entries.length > 0 || toDo.length > 0)
      : givenNumber(number, last.version);
  const version = next.join(".");
  const name = `v${version}`;
  const changes = changesIn(cwd, last.base, commit);
  const notes = notesOf({ commit, changes, toDo, entries, titles });
  const released = commitWith(cwd, commit, version);
  checkOnlyVersion(cwd, commit, released, version);
  const who = git(cwd, ["var", "GIT_COMMITTER_IDENT"]).trim();
  const head = `object ${released}\ntype commit\ntag ${name}\ntagger ${who}`;
  const tag = git(cwd, ["mktag"], { input: `${head}\n\n${name}\n\n${notes}\n` }).trim();
  // Never forced: a tag of that name that is there already refuses it, and the next run reads it.
  gitAsk(cwd, ["push", "--quiet", REMOTE, `${tag}:refs/tags/${name}`]);
  return { name, notes };
}

/** The notes in a tag that is there; none in one that a person made without a text. */
function notesIn(cwd, { name, tag }) {
  const run = gitRun(cwd, ["cat-file", "tag", tag]);
  const text = run.status === 0 ? run.stdout.slice(run.stdout.indexOf("\n\n") + 2) : "";
  return { name, notes: text.replace(`${name}\n\n`, "").trim() };
}

/** The repository on GitHub as `owner/name`, when the remote is there. */
function onGitHub(cwd) {
  const url = gitRun(cwd, ["config", "--get", `remote.${REMOTE}.url`]).stdout.trim();
  return /^(?:https:\/\/(?:[^@/]+@)?|(?:ssh:\/\/)?git@)github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(
    url,
  )?.[1];
}

/** The address of the release page of a tag that is on the forge; made when it is not there. */
function pageOf(repository, name, file) {
  const where = ["--repo", `${HOST}/${repository}`];
  try {
    try {
      return JSON.parse(gh(HOST, ["release", "view", name, ...where, "--json", "url"], "")).url;
    } catch (error) {
      if (!/release not found/i.test(error.message)) throw error;
    }
    const text = ["--title", name, "--notes-file", file];
    return gh(HOST, ["release", "create", name, ...where, "--verify-tag", ...text], "").trim();
  } catch (error) {
    // `fatal`: there is no `gh`, or it is not signed in.
    if (error.fatal) throw error;
    throw new Later(`${name} is tagged and has no release page yet: ${plain(error.message)}`);
  }
}

/** Releases the commit `cwd` is on, or goes on with its release. `reader` stands in for the built one. */
export async function release(cwd, { number, reader } = {}) {
  const commit = git(cwd, ["rev-parse", "--verify", "HEAD^{commit}"]).trim();
  const remote = readRemote(cwd);
  const made = remote.releases.find(({ base }) => base === commit);
  if (made === undefined) {
    const reason = whyNot(cwd, remote, commit);
    if (reason !== undefined) return { result: "nothing", reason };
  } else if (number !== undefined && made.name !== `v${number}`)
    throw new Error(`${commit} is released as ${made.name}: one commit has one number`);
  const { name, notes } = made
    ? notesIn(cwd, made)
    : await tagNew(cwd, remote, commit, { number, reader });
  const file = resolve(cwd, NOTES);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `# ${name}\n\n${notes}\n`);
  const outputs = { result: "released", version: name, commit };
  const repository = onGitHub(cwd);
  if (repository !== undefined) outputs.page = pageOf(repository, name, file);
  return outputs;
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  const [option, number, ...more] = process.argv.slice(2);
  if (option === undefined || (option === "--number" && number !== undefined && more.length === 0))
    await asStage(() => release(process.cwd(), { number }));
  else {
    process.stderr.write("usage: node release.mjs [--number <number>.<number>.<number>]\n");
    process.exitCode = 2;
  }
}
