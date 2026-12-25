/**
 * What the tests of benchmark tasks share (docs/measure.md, "Checking a task"): a factory with one
 * repository and an empty suite `past`, tasks written into it by hand on two commits of that
 * repository, and a scripted model in place of the one that reads a task.
 */
import { join } from "node:path";
import { stringify } from "yaml";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { openBenchStore } from "../../src/measure/paths.js";
import { registerFactory } from "../../src/registry/registry.js";
import { put } from "./bench-suite-kit.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  makeRepo,
  personEnv,
  sampleRules,
  writeFactory,
} from "./helpers.js";

const REPO = "acme-test/app";

/** A module with one function, as a test asks for it. */
export const module = (name: string, body: string): string =>
  `export const ${name} = ${body};\n`;

/** A test file: `lines` with `assert` at hand. */
export const testFile = (...lines: string[]): string =>
  `import assert from "node:assert/strict";\n${lines.join("\n")}\n`;

export interface HandMade {
  slug: string;
  prompt?: string;
  /** The files of the real change, by path. */
  change: Record<string, string>;
  /** The tests that landed with it; the exam. */
  exam: Record<string, string>;
  checks: { name: string; run: string }[];
  otherTests?: string[];
  names?: string[];
}

/** What the model that reads a task answers. */
interface Lists {
  examAsks: string[];
  requestAsks: string[];
}

interface Reader {
  says: Lists;
  asked: string[];
}

export async function taskHome(temp: (prefix: string) => string) {
  const home = temp("bench-tasks-home");
  const env = personEnv({ OFS_HOME: home });
  const checkout = makeRepo(
    join(temp("repo"), "app"),
    "git@github.com:acme-test/app.git",
  );
  const commit = (files: Record<string, string>, message: string): string => {
    for (const [path, text] of Object.entries(files))
      put(join(checkout, path), text);
    gitIn(checkout, "add", "-A");
    gitIn(checkout, "commit", "-q", "-m", message);
    return gitIn(checkout, "rev-parse", "HEAD");
  };
  commit(
    {
      "src/double.mjs": module("double", "(n) => 2 * n"),
      "test/double.test.mjs": testFile(
        'import { double } from "../src/double.mjs";',
        "assert.equal(double(2), 4);",
      ),
    },
    "the code so far",
  );
  const factory = writeFactory(temp("factory"), {
    name: "past-factory",
    repositories: [{ owner: "acme-test", name: "app" }],
  });
  const suiteDir = join(factory, "benchmarks", "past");
  const slugs: string[] = [];
  const writeManifest = () =>
    put(
      join(suiteDir, "suite.yaml"),
      stringify({ name: "Past work", worker: "implementer", tasks: slugs }),
    );
  writeManifest();
  const { factory: entry } = await registerFactory(factory, {
    env,
    checkouts: { [REPO]: checkout },
  });

  /** What the reader says next, and how often it was asked. */
  const reader: Reader = {
    says: { examAsks: [], requestAsks: [] },
    asked: [],
  };
  const rules: FakeRule[] = [
    {
      kind: "judge",
      reply: (turn) => {
        reader.asked.push(turn.prompt);
        return { result: { ...reader.says } };
      },
    },
  ];
  /** The rules of the agents of a task that runs. */
  const script = (...more: FakeRule[]) => rules.unshift(...more);
  const ofs = (args: string[], extra: NodeJS.ProcessEnv = {}) =>
    cli(args, {
      home,
      cwd: factory,
      env: extra,
      driverFactory: fakeDrivers([...rules, ...sampleRules()]).factory,
    });

  /** Commits the change on a branch of its own and writes the task made from it. */
  const add = (made: HandMade): void => {
    const start = gitIn(checkout, "rev-parse", "main");
    gitIn(checkout, "checkout", "-q", "-b", `real-${made.slug}`);
    const end = commit({ ...made.change, ...made.exam }, made.slug);
    gitIn(checkout, "checkout", "-q", "main");
    for (const [path, text] of Object.entries(made.exam))
      put(join(suiteDir, "exams", made.slug, path), text);
    slugs.push(made.slug);
    writeManifest();
    put(
      taskFile(made.slug),
      stringify({
        title: made.slug,
        prompt: made.prompt ?? "Add the area of a rectangle.",
        successCriteria: "The area is right.",
        startingRepoRefs: [`github.com:${REPO}@${start}`],
        "x-ofs": {
          checks: made.checks,
          examFiles: `exams/${made.slug}`,
          ...(made.names?.length && { names: made.names }),
          ...(made.otherTests && { otherTests: made.otherTests }),
          origin: {
            change: [`github.com:${REPO}@${end}`],
            author: { kind: "person" },
          },
        },
      }),
    );
  };
  const taskFile = (slug: string) => join(suiteDir, "tasks", `${slug}.yaml`);
  const benchStore = () =>
    openBenchStore({ name: entry.name, root: entry.path }, { env });

  return {
    home,
    env,
    checkout,
    commit,
    factory,
    entry,
    suiteDir,
    taskFile,
    reader,
    script,
    ofs,
    add,
    benchStore,
  };
}

/** The rule of the implementer that writes these files. */
export const writes = (files: Record<string, string>): FakeRule => ({
  kind: "stage",
  stage: "implement",
  reply: reply.done({ summary: "made the change" }, { files }),
});

/** A right change with its exam: what the tests take away from it is what a check has to notice. */
export const areaTask = (over: Partial<HandMade> = {}): HandMade => ({
  slug: "area",
  change: {
    "src/area.mjs": module("areaOf", "(width, height) => width * height"),
  },
  exam: {
    "test/area.test.mjs": testFile(
      'import { areaOf } from "../src/area.mjs";',
      "assert.equal(areaOf(3, 4), 12);",
    ),
  },
  checks: [{ name: "exam", run: "node test/area.test.mjs" }],
  names: ["areaOf in src/area.mjs", "src/area.mjs (a new file)"],
  ...over,
});
