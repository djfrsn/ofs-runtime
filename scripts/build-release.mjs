// Writes dist/app/release.json, the newest release this build is at or after, which the control room
// shows as its version (`src/ui/server/version.ts`): node scripts/build-release.mjs [folder]
//
// A release's tag stands on a commit of its own beside main, whose parent is the released commit. A
// build is after that release when it holds the tag's commit or that parent. Without git, or without
// a release behind the commit, there is no file and the control room shows package.json's version.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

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

/** Newest first. A package installed inside another repository is not that repository's build. */
const tags = existsSync(join(folder, ".git"))
  ? (git("tag", "--list", "v*", "--sort=-version:refname") ?? "").split("\n")
  : [];
const release = tags
  .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
  .find((tag) => isBehind(tag) || isBehind(`${tag}^`));

if (release === undefined) rmSync(out, { force: true });
else {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify({ version: release.slice(1) })}\n`);
}
process.stdout.write(`build-release: ${release ?? "no release is known"}\n`);
