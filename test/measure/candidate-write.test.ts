// @module-tag data
/**
 * Writing a benchmark task into a suite (docs/measure.md, "A task from finished work"): a write that
 * is killed at any point leaves a factory whose tasks can run, and can be given again.
 */
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import { validateFactory } from "../../src/load/index.js";
import type { Candidate } from "../../src/measure/candidate.js";
import {
  placingSteps,
  writeCandidate,
} from "../../src/measure/candidate-write.js";
import { put } from "../runtime/bench-suite-kit.js";
import { gitIn, makeRepo, useTemp, writeFactory } from "../runtime/helpers.js";

const temp = useTemp();
const SUITE = "benchmarks/past";
const MANIFEST =
  "# kept\nname: Past work\nworker: implementer\ntasks:\n  - one\n";

function setUp() {
  const checkout = makeRepo(
    join(temp("repo"), "app"),
    "git@github.com:acme-test/app.git",
  );
  put(join(checkout, "test/a.test.mjs"), "// the exam\n");
  gitIn(checkout, "add", "-A");
  gitIn(checkout, "commit", "-q", "-m", "the change");
  const commit = gitIn(checkout, "rev-parse", "HEAD");
  const task = (slug: string) => ({
    title: "A task",
    prompt: "Do it.",
    successCriteria: "It is done.",
    startingRepoRefs: [`github.com:acme-test/app@${commit}`],
    "x-ofs": {
      checks: [{ name: "exam", run: "node test/a.test.mjs" }],
      examFiles: `exams/${slug}`,
    },
  });
  const factory = writeFactory(temp("factory"), {
    name: "past-factory",
    repositories: [{ owner: "acme-test", name: "app" }],
  });
  put(join(factory, SUITE, "suite.yaml"), MANIFEST);
  put(join(factory, SUITE, "tasks/one.yaml"), JSON.stringify(task("one")));
  put(join(factory, SUITE, "exams/one/test/a.test.mjs"), "// the exam\n");
  const write = (
    root: string,
    slug: string,
    finish = async (): Promise<Candidate["data"]> => task(slug),
  ) =>
    writeCandidate(
      root,
      "past",
      {
        slug,
        data: task(slug),
        checkout,
        commit,
        exam: ["test/a.test.mjs"],
        notes: [],
      },
      finish,
    );
  return { factory, task, write };
}

async function errorsOf(factory: string) {
  const { diagnostics } = await validateFactory(factory);
  return diagnostics.filter(({ severity }) => severity === "error");
}

const manifestOf = (factory: string): string =>
  readFileSync(join(factory, SUITE, "suite.yaml"), "utf8");
const tasksOf = (factory: string): string[] =>
  z.object({ tasks: z.array(z.string()) }).parse(parse(manifestOf(factory)))
    .tasks;

it("a write that is killed at any point leaves the factory valid, and the next one starts anew", async () => {
  const { factory, task, write } = setUp();
  // Before the two files: the exam is there, and nothing names it.
  await expect(
    write(factory, "two", () => Promise.reject(new Error("killed"))),
  ).rejects.toThrow("killed");
  expect(await errorsOf(factory)).toEqual([]);
  expect(manifestOf(factory)).toBe(MANIFEST);

  const copies = temp("killed");
  const texts = {
    task: JSON.stringify(task("two")),
    manifest: `${MANIFEST}  - two\n`,
  };
  const { length } = placingSteps(factory, "two", texts);
  let away = 0;
  for (let made = 1; made <= length; made += 1) {
    const copy = join(copies, String(made));
    cpSync(factory, copy, { recursive: true });
    const steps = placingSteps(join(copy, SUITE), "two", texts);
    for (const step of steps.slice(0, made)) step();
    expect(await errorsOf(copy), `after step ${made}`).toEqual([]);
    const done =
      existsSync(join(copy, SUITE, "suite.yaml")) &&
      tasksOf(copy).includes("two");
    if (!existsSync(join(copy, SUITE, "suite.yaml"))) away += 1;

    // The next command takes back what is there of it, or finds it whole.
    await write(copy, "three");
    const first = done ? ["one", "two", "three"] : ["one", "three"];
    expect(tasksOf(copy)).toEqual(first);
    expect(await errorsOf(copy)).toEqual([]);
    expect(manifestOf(copy)).toMatch(/^# kept\n/);
    expect(existsSync(join(copy, SUITE, ".adding"))).toBe(false);
    // Given again, it is written, once.
    if (done) await expect(write(copy, "two")).rejects.toThrow("already");
    else await write(copy, "two");
    expect(tasksOf(copy).toSorted()).toEqual(["one", "three", "two"]);
    expect(await errorsOf(copy)).toEqual([]);
  }
  // The moments between the two files were among them.
  expect(away).toBe(2);
});

it("two tasks written into one suite at once are both in it", async () => {
  const { factory, write } = setUp();
  await Promise.all([write(factory, "two"), write(factory, "three")]);
  expect(tasksOf(factory).toSorted()).toEqual(["one", "three", "two"]);
  expect(await errorsOf(factory)).toEqual([]);
});
