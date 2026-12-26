// @module-tag ordinary
/**
 * `scripts/build-release.mjs`: the release a build says it is, against releases that the release
 * script made in a local repository. That a built `ofs`, its runner and its control room say what the
 * file holds is in `test/cli/packed.test.ts`.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import { releaseRepos } from "../factory/release-setup.js";
import { git } from "../helpers/delivery.js";
import { useTemp } from "../runtime/helpers.js";

const SCRIPT = resolve("scripts/build-release.mjs");
const Versioned = z.object({ version: z.string() });
const temp = useTemp();

/** What a build in `folder` writes down; undefined when it leaves the version to package.json. */
function built(folder: string): z.infer<typeof Versioned> | undefined {
  execFileSync(process.execPath, [SCRIPT, folder], { stdio: "pipe" });
  const file = join(folder, "dist", "app", "release.json");
  if (!existsSync(file)) return undefined;
  return Versioned.parse(JSON.parse(readFileSync(file, "utf8")));
}

/** v0.3.0 by hand on main, v0.3.1 by the release script beside it, and two changes after that. */
async function released() {
  const at = releaseRepos(temp("version"));
  const tested = at.land("One (#1)");
  await at.release(tested);
  at.land("Two (#2)");
  const newest = at.land("Three (#3)");
  git(at.work, "fetch", "-q", "--tags", "origin", "main");
  /** A build of `commit` in a checkout that has the release tags. */
  const of = (commit: string) => {
    git(at.work, "checkout", "-q", "--detach", commit);
    return built(at.work);
  };
  return { ...at, tested, newest, of };
}

it("AC1: is the release's for its tag and for the tested commit the tag stands on", async () => {
  const { of, tested } = await released();
  expect(of("v0.3.1")).toEqual({ version: "0.3.1" });
  expect(of(tested)).toEqual({ version: "0.3.1" });
});

it("AC1: is the release's in the clone of the tag alone that a deploy builds", async () => {
  const { remote } = await released();
  const clone = join(temp("clone"), "part");
  const from = `file://${remote}`;
  git(remote, "clone", "-q", "--depth", "1", "--branch", "v0.3.1", from, clone);
  expect(built(clone)).toEqual({ version: "0.3.1" });
});

it("AC2: names the newest release the build is after, and how many commits it is ahead", async () => {
  const { of, work, newest, tested } = await released();
  expect(of(newest)).toEqual({ version: "0.3.1+2" });
  expect(of(`${newest}^`)).toEqual({ version: "0.3.1+1" });
  // 0.10 is after 0.9, a build from before a release does not name it, and a candidate is none.
  git(work, "tag", "v0.9.0", tested);
  git(work, "tag", "v0.10.0", newest);
  git(work, "tag", "v1.0.0-rc.1", newest);
  expect(of(newest)).toEqual({ version: "0.10.0" });
  expect(of(`${newest}^`)).toEqual({ version: "0.9.0+1" });
  expect(of(tested)).toEqual({ version: "0.9.0" });
});

it("AC3: is left to package.json where git does not know the commit or its tag", async () => {
  const { of, work, remote } = await released();
  expect(of("v0.3.1")).toEqual({ version: "0.3.1" });
  // The commit of the release with only the tag of the one before: the earlier build's file goes.
  git(work, "tag", "-d", "v0.3.1");
  expect(built(work)).toBeUndefined();
  const files = readFileSync(join(work, "package.json"), "utf8");
  expect(JSON.parse(files)).toMatchObject({ version: "0.3.1" });
  // Its files without git, also inside a repository of something else that has releases.
  for (const folder of [temp("files"), join(remote, "..", "other", "ofs")]) {
    cpSync(join(work, "package.json"), join(folder, "package.json"));
    expect(built(folder)).toBeUndefined();
  }
});
