// Writes dist/app/release.json, the newest release this build is at or after, which every part of the
// runtime says as its version (`src/runtime/version.ts`): node scripts/build-release.mjs [folder]
//
// `0.4.2` for a build of the release, `0.4.2+3` for one that is three commits ahead of it. A
// release's tag stands on a commit of its own beside main, whose parent is the released commit; one
// made by hand may stand on main. A build is after a release when it holds the tag's commit, or the
// released commit that the tag's commit names. There is no file without
// git, without a release behind the commit, and where package.json names a newer one than the tags
// here do (a release's own commit, without its tag): then the version is package.json's.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gt } from "semver";

const folder = resolve(process.argv[2] ?? join(import.meta.dirname, ".."));
const out = join(folder, "dist", "app", "release.json");

/** What git says, or undefined where it says no or is not there. */
function git(...args) {
  try {
    return execFileSync("git", ["-C", folder, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

const isBehind = (commit) =>
  git("merge-base", "--is-ancestor", commit, "HEAD") !== undefined;

/**
 * The commit of main that a release beside it holds: the parent, which its message names
 * (`factory/release/release.mjs`). None for a tag that was put on a commit of main itself.
 */
function releasedBy(tag) {
  const said = git("log", "-1", "--format=%P%n%B", tag) ?? "";
  const [parent, ...message] = said.split("\n");
  const names = `The version of ${parent}, and nothing else.`;
  return message.includes(names) ? [parent] : [];
}

/** The version of a build that is at or after the release `tag`; undefined for any other. */
function versionAfter(tag) {
  const base = [tag, ...releasedBy(tag)].find(isBehind);
  if (base === undefined) return undefined;
  const ahead = git("rev-list", "--count", `${base}..HEAD`);
  return ahead === "0" ? tag.slice(1) : `${tag.slice(1)}+${ahead}`;
}

function newestRelease() {
  // A package installed inside another repository is not that repository's build.
  if (!existsSync(join(folder, ".git"))) return undefined;
  const tags = git("tag", "--list", "v*", "--sort=-version:refname") ?? "";
  for (const tag of tags.split("\n")) {
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) continue;
    const version = versionAfter(tag);
    if (version !== undefined) return version;
  }
  return undefined;
}

const files = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
const release = newestRelease();
const known = release !== undefined && !gt(files.version, release);

if (!known) rmSync(out, { force: true });
else {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify({ version: release })}\n`);
}
process.stdout.write(
  `build-release: ${known ? release : `${files.version}, by package.json`}\n`,
);
