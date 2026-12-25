/**
 * A benchmark task from a finished task (docs/measure.md, "A task from finished work"): a task that
 * really ran, its change squashed onto main, and what `ofs bench candidate` writes of both.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { newEvent } from "../../src/exec/events.js";
import { validateFactory } from "../../src/load/index.js";
import { loadSuite } from "../../src/measure/suite.js";
import { readExamFiles } from "../../src/measure/trial-exam.js";
import { trialRequest } from "../../src/measure/trial-request.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { module, taskHome, testFile, writes } from "./bench-task-kit.js";
import { gateIdFrom, gitIn, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();
const REQUEST = "Give the code a function for the area of a rectangle.";
const CHANGE = {
  "change.txt": "ready\n",
  "src/area.mjs": module("areaOf", "(width, height) => width * height"),
  "test/area.test.mjs": testFile(
    'import { areaOf } from "../src/area.mjs";',
    'import { double } from "../src/double.mjs";',
    "assert.equal(areaOf(3, 4), double(6));",
  ),
};

type Home = Awaited<ReturnType<typeof taskHome>>;

/** A task that ran to its end; its work is on its branch, and on no other. */
async function finished(
  home: Home,
  files: Record<string, string> = CHANGE,
  request = REQUEST,
): Promise<string> {
  const factoryFile = join(home.factory, "factory.yaml");
  writeFileSync(
    factoryFile,
    readFileSync(factoryFile, "utf8").replace(
      "            run: test -f change.txt\n",
      [
        "            run: node test/double.test.mjs",
        "          - name: area",
        "            run: test ! -f test/area.test.mjs || node test/area.test.mjs",
        "",
      ].join("\n"),
    ),
  );
  home.script(writes(files));
  const criteria = join(temp("criteria"), "criteria.md");
  writeFileSync(criteria, "- A rectangle of 3 by 4 has an area of 12.\n");
  const ran = await home.ofs(["run", request, "--criteria", criteria]);
  const id = taskIdFrom(ran.out);
  const ended = await home.ofs(["answer", gateIdFrom(ran.out), "approve"]);
  expect(ended.code, ended.err).toBe(0);
  return id;
}

/** Work of somebody else lands, then the task's change as one commit. */
function squash({ checkout, commit }: Home, id: string): string {
  commit({ "other.txt": "other work\n" }, "other work");
  gitIn(checkout, "merge", "-q", "--squash", `ofs/${id}`);
  gitIn(checkout, "commit", "-q", "-m", "the change");
  return gitIn(checkout, "rev-parse", "HEAD");
}

async function inLog(
  { env, entry }: Home,
  id: string,
  events: ReturnType<typeof newEvent>[],
): Promise<void> {
  const runtime = openRuntime({ env });
  runtime.store(entry).append(id, events, { runId: id });
  await runtime.close();
}

const merged = (commit: string) =>
  newEvent("task.intervened", {
    kind: "merge",
    text: "merged",
    by: "runtime",
    channel: "runner",
    noticed: { in: "delivery", commit },
  });

it("AC1, AC4: a finished task whose change is on main becomes a task of the suite, with the names its exam needs", async () => {
  const home = await taskHome(temp);
  const id = await finished(home);

  // Not on main as far as the log knows: refused, and nothing is written.
  const early = await home.ofs(["bench", "candidate", id, "past"]);
  expect(early.code).not.toBe(0);
  expect(early.err).toContain("does not say that its change landed");
  // A person's note says that it landed, and in no commit: it does not help, and is not advised.
  await home.ofs(["note", id, "merged by hand", "--kind", "merge"]);
  const noted = await home.ofs(["bench", "candidate", id, "past"]);
  expect(noted.err).toContain("but not in which commit");
  expect(early.err + noted.err).not.toContain("ofs note");
  expect(existsSync(join(home.suiteDir, "tasks"))).toBe(false);

  const start = () => gitIn(home.checkout, "rev-parse", "HEAD~1");
  const landed = squash(home, id);
  await inLog(home, id, [merged(landed)]);
  // An agent may make one: it decides nothing by it.
  const made = await home.ofs(["bench", "candidate", id, "past"], {
    CLAUDECODE: "1",
  });
  expect(made.code, made.err).toBe(0);
  expect(made.out).toContain(`benchmarks/past/tasks/${id}.yaml`);
  expect(made.out).toContain("areaOf in src/area.mjs");

  const data = parse(readFileSync(home.taskFile(id), "utf8"));
  expect(data).toMatchObject({
    prompt: expect.stringContaining(REQUEST),
    startingRepoRefs: [`github.com:acme-test/app@${start()}`],
    "x-ofs": {
      examFiles: `exams/${id}`,
      names: ["areaOf in src/area.mjs", "src/area.mjs (a new file)"],
      origin: {
        task: id,
        change: [`github.com:acme-test/app@${landed}`],
        author: { kind: "model", model: "test-model" },
      },
    },
  });
  expect(data.prompt).toContain("A rectangle of 3 by 4 has an area of 12.");

  // The suite takes it, and a trial's agent is told the names.
  const { effective } = await validateFactory(home.factory);
  if (effective === undefined) throw new Error("the factory is not valid");
  const suite = loadSuite(effective, "past");
  const [task] = suite.tasks;
  if (task === undefined) throw new Error("the suite has no task");
  expect(readExamFiles(suite.dir, task).map(({ path }) => path)).toEqual([
    "test/area.test.mjs",
  ]);
  const told = trialRequest(task);
  expect(told).toContain("- areaOf in src/area.mjs");
  expect(told).not.toContain(landed);
  expect(told).not.toContain("double in");

  // Twice is refused: what a person edited in the file stays.
  const twice = await home.ofs(["bench", "candidate", id, "past"]);
  expect(twice.code).not.toBe(0);
  expect(twice.err).toContain(`task ${id} is in suite past already`);
});

it("the exam is run by the approved proof plan's test, and the task's other checks are the other tests; the candidate passes its checks", async () => {
  const home = await taskHome(temp);
  const id = await finished(home);
  const planDigest = "a".repeat(64);
  const gate = { gate: "plan", planDigest };
  await inLog(home, id, [
    newEvent("proof.plan.recorded", {
      ...gate,
      visit: 1,
      approve: ["approve"],
      plan: {
        criteria: [
          {
            id: "AC1",
            text: "the area is right",
            proof: {
              type: "test",
              run: "node test/area.test.mjs",
              files: ["test/area.test.mjs"],
            },
          },
        ],
      },
      unproven: [],
      commands: [],
    }),
    newEvent("proof.plan.approved", {
      ...gate,
      planStage: "plan",
      planVisit: 1,
      gateId: "g-aaaaaa",
      choice: "approve",
      by: "human",
    }),
    merged(squash(home, id)),
    // The task's last commit is one the checkout does not have.
    newEvent("workspace.committed", {
      visit: 1,
      repository: "acme-test/app",
      dir: "app",
      commit: "b".repeat(40),
      paths: [],
      pathCount: 0,
    }),
  ]);
  const made = await home.ofs(["bench", "candidate", id, "past"]);
  expect(made.code, made.err).toBe(0);
  expect(made.err).toContain("so nobody compared it with commit");
  const { "x-ofs": xofs } = parse(readFileSync(home.taskFile(id), "utf8"));
  expect(xofs.checks[0]).toMatchObject({
    name: "exam-AC1",
    run: "node test/area.test.mjs",
  });
  expect(xofs.otherTests).toEqual(["change-file", "area"]);

  const checked = await home.ofs(["bench", "check", "past"]);
  expect(checked.code, checked.err).toBe(0);
  expect(checked.out).toContain("3 of 5 checks passed");
  expect(checked.out).toContain("request: a person decides");
});

it("leaves the grades of a scorer out of the request it copies, and says so", async () => {
  const home = await taskHome(temp);
  const request = [
    REQUEST,
    "",
    "The problem that repeats: judge failed the run: 1 signal from 1 task (another).",
    "- e-abc123 (task another, stage implement): judge-failed Quality",
    "  > It repeats the code of the neighbour.",
    "",
    "Keep it small.",
  ].join("\n");
  const id = await finished(home, CHANGE, request);
  await inLog(home, id, [merged(squash(home, id))]);
  const made = await home.ofs(["bench", "candidate", id, "past"]);
  expect(made.code, made.err).toBe(0);
  expect(made.err).toContain("note: the request held grades of a scorer");
  const file = readFileSync(home.taskFile(id), "utf8");
  expect(file).not.toMatch(/judge-failed|repeats the code|another/);
  const { prompt } = parse(file);
  expect(prompt).toContain(REQUEST);
  expect(prompt).toContain("- (the grade of a scorer, left out)\n");
  expect(prompt).toContain("Keep it small.");
});

it("a change without a test, and one that landed in part, make no benchmark task", async () => {
  const home = await taskHome(temp);
  const { "test/area.test.mjs": _test, ...untested } = CHANGE;
  const id = await finished(home, untested);
  await inLog(home, id, [merged(squash(home, id))]);
  const none = await home.ofs(["bench", "candidate", id, "past"]);
  expect(none.code).not.toBe(0);
  expect(none.err).toContain("so there is no exam");

  const part = home.commit({ "change.txt": "only this\n" }, "a part of it");
  await inLog(home, id, [merged(part)]);
  const half = await home.ofs(["bench", "candidate", id, "past"]);
  expect(half.err).toContain("does not hold the whole change");
});
