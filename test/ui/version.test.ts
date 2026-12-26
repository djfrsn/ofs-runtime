// @module-tag ordinary
/**
 * The version the control room shows: `scripts/build-release.mjs` on a scratch repository whose
 * releases stand beside main, as this one's do, and what `shownVersion` makes of its file.
 */
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { shownVersion } from "../../src/ui/server/version.js";
import { copyRepo } from "../helpers/repo-template.js";
import { gitIn, useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const SCRIPT = resolve("scripts/build-release.mjs");

const commit = (folder: string, words: string) =>
  gitIn(folder, "commit", "-q", "--allow-empty", "-m", words);

/** Tags a commit of its own on top of the newest of main, and goes back to main. */
function release(folder: string, tag: string) {
  gitIn(folder, "checkout", "-q", "--detach");
  commit(folder, tag);
  gitIn(folder, "tag", tag);
  gitIn(folder, "checkout", "-q", "main");
}

function built(folder: string): string {
  execFileSync(process.execPath, [SCRIPT, folder], { stdio: "pipe" });
  return shownVersion(pathToFileURL(`${folder}/`));
}

it("a build shows the newest release it is at or after, and without one the version of its package", () => {
  const folder = copyRepo(join(temp("version"), "repo"), {
    "package.json": '{ "version": "0.3.0" }\n',
  });
  expect(built(folder)).toBe("0.3.0");
  release(folder, "v0.9.0");
  commit(folder, "work");
  release(folder, "v0.10.0");
  gitIn(folder, "tag", "v1.0.0-rc.1");
  expect(built(folder)).toBe("0.10.0");
  commit(folder, "later work");
  expect(built(folder)).toBe("0.10.0");
  // On the release's own commit, and on one from before a release.
  gitIn(folder, "checkout", "-q", "v0.9.0");
  expect(built(folder)).toBe("0.9.0");
  gitIn(folder, "checkout", "-q", "main");
  release(folder, "v0.11.0");
  gitIn(folder, "checkout", "-q", "main~1");
  expect(built(folder)).toBe("0.10.0");
  // A build that knows no release takes away what an earlier one wrote.
  for (const tag of ["v0.9.0", "v0.10.0", "v0.11.0"])
    gitIn(folder, "tag", "-d", tag);
  expect(built(folder)).toBe("0.3.0");
});

it("a folder that names no version anywhere shows 0.0.0", () => {
  expect(shownVersion(pathToFileURL(`${temp("no-version")}/`))).toBe("0.0.0");
});
