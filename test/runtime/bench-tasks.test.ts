/**
 * The checks of a benchmark task (docs/measure.md, "Checking a task"): the exam on the starting
 * commit and on the real change, the faults it has to notice, the names, the lists of a model and
 * the decision that is a person's. The copies and the exams are real; the model is scripted.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { TaskState } from "../../src/measure/task-state-types.js";
import { decideTasks } from "../../src/runtime/bench-decide.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { DEAD_PID } from "../helpers/dead-pid.js";
import { put } from "./bench-suite-kit.js";
import {
  areaTask,
  module,
  taskHome,
  testFile,
  type HandMade,
} from "./bench-task-kit.js";
import { closeBeforeRemoval, useTemp } from "./helpers.js";

const temp = useTemp();

type Home = Awaited<ReturnType<typeof taskHome>>;

async function homeWith(...tasks: HandMade[]): Promise<Home> {
  const home = await taskHome(temp);
  for (const task of tasks) home.add(task);
  return home;
}

async function check(home: Home, ...args: string[]) {
  const ran = await home.ofs(["bench", "check", "past", "--json", ...args]);
  const states: TaskState[] = ran.out === "" ? [] : JSON.parse(ran.out);
  const [state] = states;
  if (state === undefined) throw new Error(ran.err);
  return { ...ran, state, text: (name: string) => textOf(state, name) };
}

const textOf = ({ checks }: TaskState, name: string) => {
  const found = checks.find((one) => one.check === name);
  return `${found?.state}: ${found?.text}`;
};

const passed = (all: TaskState[]) =>
  all[0]?.checks.filter(({ state }) => state === "passed").length;

const decide = (...more: string[]) =>
  ["bench", "accept", "past", "area", "--reason", "it is fine"].concat(more);

it("a task whose exam fails before the change, passes after it and notices faults waits for a person", async () => {
  const home = await homeWith(
    areaTask({
      checks: [
        { name: "exam", run: "node test/area.test.mjs" },
        { name: "others", run: "node test/double.test.mjs" },
      ],
      otherTests: ["others"],
    }),
  );
  // What a check that was killed left behind.
  const store = home.benchStore();
  const left = join(store.paths.dir, "checks", `${DEAD_PID}-left`);
  store.close();
  put(join(left, "copy/file.txt"), "half a copy\n");
  const { code, err, state, text } = await check(home);
  expect(existsSync(left)).toBe(false);
  expect(err).toContain(
    "1 task(s) to check: at most 7 runs of the exams, each in a fresh copy; one model call for each of 1 (",
  );
  expect(code, err).toBe(0);
  expect(text("names")).toMatch(/^passed/);
  expect(text("exam")).toMatch(/^passed/);
  expect(text("faults")).toBe("passed: the exam noticed 1 of 1 faults");
  expect(text("request")).toMatch(/^decide: .* found no gap/);
  expect(text("trial")).toBe("open: no try-out ran it yet");
  expect(state.gaps).toMatchObject({ examAsks: [], requestAsks: [] });
  // The reader is given the request as an agent is, and the exam.
  expect(home.reader.asked).toHaveLength(1);
  expect(home.reader.asked[0]).toContain("areaOf in src/area.mjs");
  expect(home.reader.asked[0]).toContain("assert.equal(areaOf(3, 4), 12);");

  // Made again, nothing is left to do: no exam is run and no model is asked.
  const again = await check(home);
  expect(again.err).toContain("nothing is left for this command to run");
  expect(home.reader.asked).toHaveLength(1);
});

it("checks only the tasks --task names, wherever it stands on the command line", async () => {
  const home = await homeWith(
    areaTask(),
    areaTask({ slug: "second" }),
    areaTask({ slug: "third" }),
  );
  const one = await home.ofs(["bench", "check", "past", "--task", "area"]);
  expect(one.code, one.err).toBe(0);
  expect(one.err).toContain("1 task(s) to check: at most 7 runs");
  expect(home.reader.asked).toHaveLength(1);
  const tasks = ["--task", "second"];
  const two = await home.ofs(
    ["bench", ...tasks, "check", "past"].concat("--task", "third"),
  );
  expect(two.err).toContain("2 task(s) to check");
  expect(two.err).toMatch(/^second: names/m);
  expect(two.err).toMatch(/^third: names/m);
});

it("AC2: an exam that passes on the starting commit fails the check, and is named as proving nothing", async () => {
  const home = await homeWith(
    areaTask({
      exam: {
        "test/area.test.mjs": testFile("assert.equal(3 * 4, 12);"),
      },
    }),
  );
  const { code, text } = await check(home);
  expect(code).toBe(1);
  expect(text("exam")).toBe(
    "failed: exam (node test/area.test.mjs), with test/area.test.mjs proves nothing: it passes on the starting commit already",
  );
  // What a failed check leaves open is not made: no model is asked about a task that has to change.
  expect(text("faults")).toMatch(/^open/);
  expect(home.reader.asked).toEqual([]);
});

it("AC3: an exam that passes twice and fails once on the real change fails the check, because its result changes", async () => {
  const counter = join(temp("counter"), "runs");
  writeFileSync(counter, "");
  const home = await homeWith(
    areaTask({
      exam: {
        "test/area.test.mjs": testFile(
          'import { appendFileSync, readFileSync } from "node:fs";',
          'import { areaOf } from "../src/area.mjs";',
          `appendFileSync(${JSON.stringify(counter)}, "x");`,
          // The import fails on the starting commit, so only the runs on the real change count.
          `assert.notEqual(readFileSync(${JSON.stringify(counter)}, "utf8").length, 2);`,
          "assert.equal(areaOf(3, 4), 12);",
        ),
      },
    }),
  );
  const { code, text } = await check(home);
  expect(code).toBe(1);
  expect(text("exam")).toBe(
    "failed: the result of exam (node test/area.test.mjs) changes: it passed 2 of 3 times on the real change",
  );
  expect(readFileSync(counter, "utf8")).toBe("xxx");
});

it("the repository's other tests have to pass before the change too", async () => {
  const home = await homeWith(
    areaTask({
      checks: [
        { name: "exam", run: "node test/area.test.mjs" },
        { name: "others", run: "test -f src/area.mjs" },
      ],
      otherTests: ["others"],
    }),
  );
  const { text } = await check(home);
  expect(text("exam")).toBe(
    "failed: the repository's other tests fail on the starting commit: others (test -f src/area.mjs)",
  );
});

it("passes over a setup step that needs a repository the task does not start from, as a trial does", async () => {
  const home = await homeWith(areaTask());
  const file = join(home.factory, "factory.yaml");
  writeFileSync(
    file,
    readFileSync(file, "utf8")
      .replace(
        "    name: app\n",
        "    name: app\n  - owner: acme-test\n    name: lib\n",
      )
      .replace(
        "blueprint:\n",
        "blueprint:\n  x-ofs:\n    setup:\n      - name: install-lib\n        shell: sh\n        command: test -d lib\n",
      ),
  );
  const { code, err, text } = await check(home);
  expect(code, err).toBe(0);
  expect(text("exam")).toMatch(/^passed/);
  expect(text("faults")).toMatch(/^passed/);
});

it("AC5: an exam that still passes on most broken versions fails the check, which names what got through", async () => {
  const home = await homeWith(
    areaTask({
      change: {
        "docs/area.md": "How areas are worked out.\n",
        "src/area.mjs": module("areaOf", "(width, height) => width * height"),
        "src/edge.mjs": module("edgeOf", "(width, height) => width + height"),
        "src/size.mjs": module("sizeOf", "(width) => width"),
      },
    }),
  );
  const { code, text } = await check(home);
  expect(code).toBe(1);
  expect(text("faults")).toBe(
    "failed: the exam noticed 1 of 3 faults, and at least half is needed. It still passes when the real change lacks what it did to: src/edge.mjs, src/size.mjs",
  );
});

it("a name the exam needs and the agent is not told fails the first check, and no exam is run", async () => {
  const home = await homeWith(areaTask({ names: [] }));
  const { code, text } = await check(home);
  expect(code).toBe(1);
  expect(text("names")).toContain(
    "the agent is not told it: areaOf in src/area.mjs",
  );
  expect(text("exam")).toMatch(/^open/);
});

it("AC7: what a model found is decided by a person alone, and with a reason", async () => {
  const home = await homeWith(areaTask());
  home.reader.says = {
    examAsks: ["area.test.mjs asks for whole numbers"],
    requestAsks: [],
  };
  const early = await home.ofs(
    "bench accept past area --reason fine".split(" "),
  );
  expect(early.code).not.toBe(0);
  expect(early.err).toContain("there is nothing to decide on");

  await check(home);
  const shown = await home.ofs(["bench", "tasks", "past"]);
  expect(shown.out).toContain("area.test.mjs asks for whole numbers");
  expect(shown.out).toContain("ofs bench accept past area");

  for (const agent of [{ CLAUDECODE: "1" }, { OFS_AGENT_SESSION: "1" }]) {
    const refused = await home.ofs(decide(), agent);
    expect(refused.code, refused.err).not.toBe(0);
    const runtime = openRuntime({ env: { ...home.env, ...agent } });
    closeBeforeRemoval(() => runtime.close());
    await expect(
      decideTasks(runtime, home.entry, {
        suite: "past",
        tasks: ["area"],
        accepted: true,
        reason: "it is fine",
      }),
    ).rejects.toThrow(/inside (an agent session|a coding agent)/);
  }
  const delegate = await home.ofs(decide("--as", "foreman-bot"));
  expect(delegate.code).not.toBe(0);
  const unsaid = await home.ofs(
    "bench accept past area --reason".split(" ").concat(" "),
  );
  expect(unsaid.err).toContain("needs a reason");
  const store = home.benchStore();
  const decided = [...store.rawEvents({ types: ["bench.task.decided"] })];
  // Windows removes no folder with an open file in it.
  store.close();
  expect(decided).toEqual([]);

  const accepted = await home.ofs(decide());
  expect(accepted.code, accepted.err).toBe(0);
  expect(accepted.out).toContain("accepted by a person: it is fine");
  const out = await home.ofs([
    "bench",
    "leave-out",
    "past",
    "area",
    "--reason",
    "too vague",
  ]);
  expect(out.out).toContain("left out by a person: too vague");
  // Decided against, it is not read again.
  await check(home);
  expect(home.reader.asked).toHaveLength(1);
});

it("AC8: a task whose file or exam is changed has passed nothing, and is checked again", async () => {
  const home = await homeWith(areaTask());
  await check(home);
  await home.ofs(["bench", "accept", "past", "area", "--reason", "fine"]);
  const states = async (): Promise<TaskState[]> =>
    JSON.parse((await home.ofs(["bench", "tasks", "past", "--json"])).out);
  expect(passed(await states())).toBe(4);

  const file = home.taskFile("area");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace("Add the area", "Give the area"),
  );
  expect(passed(await states())).toBe(0);
  const { text } = await check(home);
  expect(text("exam")).toMatch(/^passed/);
  expect(text("request")).toMatch(/^decide/);
  expect(home.reader.asked).toHaveLength(2);

  // The exam's files are part of the task as much as its own.
  const exam = join(home.suiteDir, "exams/area/test/area.test.mjs");
  writeFileSync(exam, `${readFileSync(exam, "utf8")}// changed\n`);
  expect(passed(await states())).toBe(0);
});
