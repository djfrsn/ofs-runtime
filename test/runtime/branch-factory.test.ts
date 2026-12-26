// @module-tag protection
/**
 * `examples/branch-factory` end to end: tasks land on the long-lived branch they started from, with
 * this repository's own landing script, and the default branch stays as it was.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { parse, parseDocument } from "yaml";
import { useBuiltCli } from "../helpers/built-cli.js";
import { reply } from "../../src/exec/fake-agent.js";
import { git } from "../helpers/delivery.js";
import {
  branchFactories,
  filesOf,
  movingClock,
} from "./branch-factories-kit.js";
import { present, saysOf, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();
const built = useBuiltCli("quick");

it("AC1: two accepted tasks are one commit each on the branch, from one run of the check, and main is unchanged", async () => {
  const at = await branchFactories(temp, built.entry());
  const main = git(at.remote, "rev-parse", "main");
  // Another landing holds the slot until both wait for it.
  const land = join(at.checkout, ".git", "ofs-land");
  const slot = join(land, "slot.json");
  mkdirSync(land, { recursive: true });
  writeFileSync(
    slot,
    JSON.stringify({ pid: process.pid, at: Date.now(), task: "t-other" }),
  );
  const clock = movingClock();
  try {
    const runs = ["one", "two"].map((file) =>
      at.run("branch-factory", [`Add file ${file}`, "--branch", "epic"], {
        now: clock.now,
      }),
    );
    const waiting = join(land, "waiting");
    await expect
      .poll(() => (existsSync(waiting) ? readdirSync(waiting).length : 0), {
        timeout: 40_000,
      })
      .toBe(2);
    rmSync(slot);
    const tasks: string[] = [];
    for (const run of await Promise.all(runs)) {
      // Its last lines: the ones before name the tasks it waited for.
      const task = present(/^task (t-\w+) "/m.exec(run.out)?.[1], run.out);
      expect(run.out, run.err).toMatch(saysOf(task, "completed"));
      tasks.push(task);
      expect(at.outputs("branch-factory", task, "land")).toMatchObject([
        {
          result: "merged",
          checked: expect.stringContaining("2 changes that landed together"),
        },
      ]);
    }

    expect(git(at.remote, "rev-parse", "main")).toBe(main);
    const commits = at.commits("epic");
    expect(commits).toHaveLength(2);
    const landed = commits.map((commit) => ({
      message: git(at.remote, "log", "-1", "--format=%B", commit),
      files: at.changed(`${commit}^`, commit),
    }));
    const wanted = ["one", "two"].map((file, i) => ({
      message: `Add file ${file}\n\nIt adds ${file}.txt.\n\nofs-task: ${tasks[i]}`,
      files: [`${file}.txt`],
    }));
    expect(landed).toHaveLength(wanted.length);
    expect(landed).toEqual(expect.arrayContaining(wanted));
    // Nothing of the tasks is left in the line.
    expect(readdirSync(waiting)).toEqual([]);
  } finally {
    clock.stop();
  }
}, 90_000);

it("a change that conflicts with the branch goes back, takes the branch in, and lands as one commit", async () => {
  let meanwhile: (() => string) | undefined;
  const at = await branchFactories(temp, built.entry(), {
    rules: [
      {
        kind: "stage",
        stage: "implement",
        reply: (turn) => {
          const again = turn.meta.visit === 2;
          // What the prompt asks for: the commit that the reason of the landing names.
          const tip = /conflicts with epic at ([0-9a-f]{40})/.exec(turn.prompt);
          if (again)
            expect(() =>
              git(
                turn.cwd,
                "merge",
                "--no-ff",
                "--no-commit",
                present(tip?.[1], turn.prompt),
              ),
            ).toThrow();
          else meanwhile?.();
          const greeting = again ? "Hi, you\n" : "Hi\n";
          return reply.done(
            { title: "Greet shortly", summary: "Hi." },
            { files: { "greeting.txt": greeting } },
          );
        },
      },
    ],
  });
  meanwhile = () =>
    at.push("epic", { "greeting.txt": "Hello, you\n" }, "Greet");
  const run = await at.run("branch-factory", [
    "Greet shortly",
    "--branch",
    "epic",
  ]);
  const task = taskIdFrom(run.out);
  expect(run.out, run.err).toMatch(saysOf(task, "completed"));
  expect(at.outputs("branch-factory", task, "land")).toMatchObject([
    { result: "behind" },
    { result: "merged" },
  ]);
  expect(at.commits("epic")).toHaveLength(2);
  expect(git(at.remote, "show", "epic:greeting.txt")).toBe("Hi, you");
}, 60_000);

it("refuses a task without a branch, or on a branch without the landing's files, before any turn", async () => {
  const at = await branchFactories(temp, built.entry());
  const without = await at.run("branch-factory", ["Add file one"]);
  expect(without.out + without.err).toContain("name the branch to land on");

  git(at.remote, "branch", "bare", "main");
  const work = join(temp("bare"), "work");
  git(at.remote, "clone", "-q", "-b", "bare", at.remote, work);
  git(work, "rm", "-q", "-r", "branch-factory/land");
  git(work, "commit", "-q", "-m", "without the landing");
  git(work, "push", "-q", "origin", "bare");
  const bare = await at.run("branch-factory", [
    "Add file one",
    "--branch",
    "bare",
  ]);
  expect(bare.out + bare.err).toContain(
    "bare does not hold branch-factory/land/",
  );
  expect(at.turns()).toEqual([]);
}, 60_000);

it("the stage for another service that the README shows sends a failed run back, and lands after one that passed", async () => {
  const path = "branch-factory/factory.yaml";
  const readme = filesOf("branch-factory")["branch-factory/README.md"] ?? "";
  const shown = /```yaml\n([\s\S]*?)```/.exec(readme)?.[1];
  const { service }: { service: unknown } = parse(
    present(shown, "the README's stage"),
  );
  const at = await branchFactories(temp, built.entry(), {
    edit: (files) => {
      const factory = parseDocument(files[path] ?? "");
      const stages = ["blueprint", "stages"];
      factory.setIn([...stages, "service"], factory.createNode(service));
      const approved = [...stages, "review", "to", 1, "stage"];
      expect(factory.getIn(approved)).toBe("land");
      factory.setIn(approved, "service");
      files[path] = factory.toString();
    },
  });
  // The first run is still going at the first look and has failed at the second; the next run passes.
  const log = join(at.bin, "service.log");
  writeFileSync(
    join(at.bin, "your-tests"),
    `#!/bin/sh\necho "$*" >> "${log}"\n[ "$1" = start ] && { echo "run-$(grep -c start "${log}")"; exit 0; }\n[ "$2" = run-2 ] && exit 0\n[ "$(grep -c "status run-1" "${log}")" = 1 ] && exit 75\nexit 1\n`,
    { mode: 0o755 },
  );
  const clock = movingClock();
  try {
    const run = await at.run(
      "branch-factory",
      ["Add file one", "--branch", "epic"],
      { now: clock.now },
    );
    const task = taskIdFrom(run.out);
    expect(run.out, run.err).toMatch(saysOf(task, "completed"));
    expect(at.outputs("branch-factory", task, "service")).toEqual([
      { result: "failed", run: "run-1" },
      { result: "passed", run: "run-2" },
    ]);
  } finally {
    clock.stop();
  }
  expect(readFileSync(log, "utf8")).toBe(
    "start\nstatus run-1\nstatus run-1\nstart\nstatus run-2\n",
  );
  expect(at.turns().filter((stage) => stage === "implement")).toHaveLength(2);
  expect(at.commits("epic")).toHaveLength(1);
}, 90_000);

it("AC4: the team's check is one line, and a change that fails it goes back and not on the branch", async () => {
  const path = "branch-factory/factory.yaml";
  const own = "echo the tests of the team said no && exit 3";
  const named = Object.values(filesOf("branch-factory"))
    .join("\n")
    .split("\n")
    .filter((line) => /npm (?:ci|test|run)/.test(line));
  expect(named).toHaveLength(1);
  const at = await branchFactories(temp, built.entry(), {
    edit: (files) => {
      files[path] = (files[path] ?? "").replace(/(LAND_CHECK: ).*/, `$1${own}`);
    },
  });
  const before = git(at.remote, "rev-parse", "epic");
  const run = await at.run("branch-factory", [
    "Add file one",
    "--branch",
    "epic",
  ]);
  const task = taskIdFrom(run.out);
  const [first] = at.outputs("branch-factory", task, "land");
  expect(first).toMatchObject({
    result: "failed",
    reason: expect.stringContaining("the tests of the team said no"),
  });
  // Four rounds, and then a person is asked.
  expect(at.turns().filter((stage) => stage === "implement")).toHaveLength(4);
  expect(run.out).toContain("ofs answer");
  expect(git(at.remote, "rev-parse", "epic")).toBe(before);
}, 90_000);
