/**
 * The built-in scorer, `quality` (docs/measure.md): a new factory has it, a finished task is judged
 * with it when a person asks and not before, and `ofs doctor` offers it to a factory without it.
 */
import { spawnSync } from "node:child_process";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { z } from "zod";
import { Store } from "../../src/exec/store.js";
import { validateFactory } from "../../src/load/index.js";
import { findScorer } from "../../src/measure/index.js";
import { readConfig } from "../../src/registry/config.js";
import { logOf } from "../review/helpers.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  present,
  taskIdFrom,
  useTemp,
} from "../runtime/helpers.js";
import { demoApp, SAMPLE_RULES } from "../runtime/one-harness-kit.js";

const temp = useTemp();
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const FILE = join("scorers", "quality", "scorer.md");

/** A new factory in an empty folder: the copy that `scripts/try.sh` and the README begin with. */
function newFactory(): string {
  const dir = temp("factory");
  cpSync(join(ROOT, "examples", "sample-factory"), dir, { recursive: true });
  return dir;
}

async function qualityOf(dir: string) {
  const { effective, diagnostics } = await validateFactory(dir);
  expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return findScorer(present(effective, "a valid factory"), "quality");
}

it("a new factory has the scorer, it validates, and an edit of its file counts", async () => {
  const dir = newFactory();
  const scorer = await qualityOf(dir);
  expect(scorer).toMatchObject({
    name: "quality",
    target: { kind: "task" },
    passingScore: 0.8,
    samplingRate: 0,
    validation: { minSamples: 20, minAgreement: 0.8 },
  });
  expect(scorer.model).toBeUndefined();
  expect(scorer.labels.map(({ value, score }) => [value, score])).toEqual([
    ["meets the request", 1],
    ["cannot tell", 0.5],
    ["misses something", 0],
  ]);

  const text = readFileSync(join(dir, FILE), "utf8");
  writeFileSync(join(dir, FILE), `${text}\nAlso look at the documents.\n`);
  const edited = await qualityOf(dir);
  expect(edited.rubric).toContain("Also look at the documents.");
  expect(edited.rubricDigest).not.toBe(scorer.rubricDigest);
});

it("this repository's own factory has the same file", () => {
  const read = (factory: string) =>
    readFileSync(join(ROOT, factory, FILE), "utf8");
  expect(read("factory")).toBe(read("examples/sample-factory"));
});

/** The score in the task's log as it is stored: a reader's copy hides the grade. */
function storedScore(home: string, taskId: string) {
  const env = { OFS_HOME: home };
  const { name, path } = present(readConfig(env).factories[0], "the factory");
  const store = Store.open({ name, root: path }, { env });
  try {
    const score = store
      .events(taskId)
      .findLast((e) => e.type === "score.recorded");
    return present(score, "a score").payload;
  } finally {
    store.close();
  }
}

it("a finished task of a new factory is judged when a person asks, not before, and 'cannot tell' does not pass", async () => {
  const home = temp("home");
  const repo = demoApp();
  const drivers = fakeDrivers([
    ...SAMPLE_RULES,
    {
      kind: "judge",
      reply: { result: { label: "cannot tell", reason: "no code to see" } },
    },
  ]);
  const options = { home, cwd: repo, driverFactory: drivers.factory };
  const run = async (...args: string[]) => {
    const done = await cli(args, options);
    expect(done.code, done.out + done.err).toBe(0);
    return done.out;
  };
  const judged = () => drivers.calls().filter((turn) => turn.kind === "judge");
  await run("register", newFactory(), "--checkout", `example/demo-app=${repo}`);
  const waiting = await cli(["run", "Add farewell(name)."], options);
  const taskId = taskIdFrom(waiting.out);
  await run("answer", gateIdFrom(waiting.out), "approve");
  const log = await logOf(home, taskId);
  expect(log.some((e) => e.type === "task.completed")).toBe(true);
  expect(log.filter((e) => e.type.startsWith("score."))).toEqual([]);
  expect(judged()).toEqual([]);

  const out = await run("score", taskId, "--scorer", "quality");
  expect(out).toContain("quality on task: graded");
  expect(judged()).toHaveLength(1);
  expect(judged()[0]?.prompt).toContain("Does the change do what was asked?");
  expect(judged()[0]?.prompt).toContain("+export function farewell(name)");
  expect(storedScore(home, taskId)).toMatchObject({
    slug: "quality",
    label: "cannot tell",
    score: 0.5,
    passed: false,
    code: { given: true },
  });

  // Its samplingRate is 0, and still a person who names only the task has it scored. The scripted
  // label is none of the factory's other scorer, so that one fails and the exit code is 1.
  const all = await cli(["score", taskId, "--force"], options);
  expect(all.out).toContain("quality on task: graded");
  expect(all.out).toContain("Review quality on stage review: no score");
  expect(all.out).not.toContain("not sampled");
  expect(all.err).toBe("");

  // The old spelling does the same and says what to write.
  const old = await cli(["score", taskId, "--ignore-sampling"], options);
  expect(old.out).toContain("already scored under this rubric");
  expect(old.out).not.toContain("not sampled");
  expect(old.err).toBe(
    `note: \`ofs score --ignore-sampling\` is an old spelling, gone in the next version; write \`ofs score <task>\`\n`,
  );
});

const Doctor = z.object({
  checks: z.array(
    z.object({ status: z.string(), check: z.string(), detail: z.string() }),
  ),
});

it.skipIf(process.platform === "win32")(
  "ofs doctor offers it to a factory without it and writes nothing; the command it prints adds it",
  async () => {
    const home = temp("home");
    const dir = newFactory();
    // The loop that counts its grades goes with it: it names a scorer that would not be there.
    for (const gone of ["scorers", join("automations", "failed-grades")])
      rmSync(join(dir, gone), { recursive: true });
    expect((await cli(["register", dir], { home })).code).toBe(0);
    const offer = async () => {
      const { out } = await cli(["doctor", "--offline", "--json"], { home });
      return parseJson(Doctor, out).checks.find((one) =>
        one.check.endsWith("quality scorer"),
      );
    };
    // Asked twice: the first look added nothing.
    await offer();
    const found = present(await offer(), "the offer");
    expect(found.status).toBe("ok");
    const command = found.detail.slice(found.detail.indexOf("mkdir -p"));
    const ran = spawnSync("sh", ["-c", command], { encoding: "utf8" });
    expect(ran.status, ran.stderr).toBe(0);
    expect(await offer()).toBeUndefined();
    expect((await qualityOf(dir)).slug).toBe("quality");
  },
);
