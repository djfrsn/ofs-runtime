/**
 * The fixture repositories are still when they are copied. `git commit` and the receiving side
 * of `git push` end by starting `git maintenance run --auto --detach`, which outlives the command
 * and creates and removes files in `.git/objects`; a copy made meanwhile lists a file that is
 * gone when it is read (`ENOENT`, syscall `cp`). So no builder of a copied repository starts it.
 * The tests that use these builders are named in decision D-unsteady-tests-2.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { makeFixtureRepo } from "../measure/helpers.js";
import { useTemp } from "../runtime/helpers.js";
import { commitAll } from "./registry.js";
import { copyRemote, copyRepo } from "./repo-template.js";

const temp = useTemp();
const FILES = { "still.txt": "still\n" };
let trace = "";
let previous: string | undefined;

beforeEach(() => {
  previous = process.env["GIT_TRACE"];
  trace = join(temp("trace"), "git.log");
  process.env["GIT_TRACE"] = trace;
});

afterEach(() => {
  if (previous === undefined) delete process.env["GIT_TRACE"];
  else process.env["GIT_TRACE"] = previous;
});

/** Each builder, and a command its trace must hold: a trace that saw nothing proves nothing. */
const BUILDERS: ReadonlyArray<readonly [string, RegExp, () => void]> = [
  [
    "copyRepo",
    /built-in: git commit/,
    () => {
      copyRepo(join(temp("repo"), "app"), FILES);
    },
  ],
  [
    "copyRemote",
    /receive-pack/,
    () => {
      copyRemote(join(temp("remote"), "app.git"), FILES);
    },
  ],
  [
    "commitAll",
    /built-in: git commit/,
    () => {
      const dir = join(temp("registry"), "app");
      mkdirSync(dir);
      writeFileSync(join(dir, "still.txt"), "still\n");
      commitAll(dir, "initial", true);
    },
  ],
  [
    "the benchmark's fixture",
    /built-in: git commit/,
    () => {
      makeFixtureRepo().cleanup();
    },
  ],
];

it.each(BUILDERS)("%s starts no background maintenance", (_, ran, make) => {
  make();
  const log = readFileSync(trace, "utf8");
  expect(log).toMatch(ran);
  expect(log.split("\n").filter((l) => l.includes("maintenance"))).toEqual([]);
});
