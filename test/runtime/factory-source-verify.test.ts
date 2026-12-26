// @module-tag protection
/**
 * The copy of a commit is verified against the commit before it is reused (427): an
 * edit that keeps a file's size, or a file added to the copy, makes the copy be rebuilt from git
 * and the rebuild logged; a resumed task runs the definition it started with and reads no copy; one process verifies an
 * unchanged copy once; a factory read from its working tree has no copy at all.
 */
import {
  cpSync,
  existsSync,
  lstatSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { factorySnapshotPath, factorySourcesLog } from "../../src/exec/home.js";
import { readConfig } from "../../src/registry/config.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import {
  REPORT,
  editKeepingSize,
  factoryRepo,
  loseCommittedFactoryYaml,
  machine,
  register,
  started,
  type Machine,
} from "./factory-source-helpers.js";
import {
  fakeDrivers,
  gitIn,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  saysOf,
} from "./helpers.js";

const temp = useTemp();

/** The factory's prompt edited to text of the same length. */
const SAME_LENGTH = "Xeport what was done.";

/** The copy of the commit `main` names, and the factory.yaml in it. */
function copyOf(m: Machine, repo: string) {
  const env = personEnv({ OFS_HOME: m.home });
  const entry = present(readConfig(env).factories[0], "the factory");
  const copy = factorySnapshotPath(
    entry.path,
    gitIn(repo, "rev-parse", "main"),
    env,
  );
  const yaml = join(copy, "tree", "factory", "factory.yaml");
  return { env, entry, copy, yaml };
}

/** Edits the copy's factory.yaml to another prompt of the same length. */
function editPrompt(copy: string, yaml: string): void {
  expect(SAME_LENGTH).toHaveLength(REPORT.length);
  editKeepingSize(
    copy,
    "factory/factory.yaml",
    readFileSync(yaml, "utf8").replace(REPORT, SAME_LENGTH),
  );
}

/** The lines of the log of rebuilt copies. */
function rebuilds(m: Machine): string[] {
  const log = factorySourcesLog(personEnv({ OFS_HOME: m.home }));
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8").trimEnd().split("\n");
}

/** A machine with the factory of a new repository registered on `main`. */
async function onMain(prefix: string, name: string) {
  const repo = factoryRepo(temp(`${prefix}-repo`), name);
  const m = machine(temp, prefix, name);
  expect((await register(m, repo, "--branch", "main")).code).toBe(0);
  return { repo, m };
}

describe("a new task on a copy that is not the commit's", () => {
  it("rebuilds a copy edited to the same size, runs the commit, and logs it", async () => {
    const { repo, m } = await onMain("same-size", "sized");
    const { copy, yaml } = copyOf(m, repo);
    editPrompt(copy, yaml);
    expect(rebuilds(m)).toEqual([]);

    const task = await started(m);
    expect(readFileSync(yaml, "utf8")).toContain(REPORT);
    expect(readFileSync(yaml, "utf8")).not.toContain(SAME_LENGTH);
    const [line, ...more] = rebuilds(m);
    expect(more).toEqual([]);
    expect(line).toContain("factory sized: the copy of commit");
    expect(line).toContain("factory/factory.yaml differs from the commit");
    expect(line).toContain("it was rebuilt from git");

    const done = await m.run(["answer", task.gateId, "approve"]);
    expect(done.code, done.err).toBe(0);
    expect(m.reportPrompts()[0]).toContain(REPORT);
    expect(m.reportPrompts()[0]).not.toContain(SAME_LENGTH);
  });

  it("rebuilds a copy a file was added to, and logs it", async () => {
    const { repo, m } = await onMain("added", "added");
    const { copy } = copyOf(m, repo);
    const added = join(copy, "tree", "factory", "added.md");
    writeFileSync(added, "not in the commit\n");

    await started(m);
    expect(existsSync(added)).toBe(false);
    const [line] = rebuilds(m);
    expect(line).toContain("factory/added.md is not in the commit");
  });
});

describe("a resumed task whose copy was edited", () => {
  it("runs the definition it started with, and does not read the commit's copy", async () => {
    const { repo, m } = await onMain("resumed", "resumed");
    const task = await started(m);
    const { copy, yaml } = copyOf(m, repo);
    editPrompt(copy, yaml);

    const done = await m.run(["answer", task.gateId, "approve"]);
    expect(done.code, done.err).toBe(0);
    expect(done.out).toMatch(saysOf(task.taskId, "completed"));
    expect(m.reportPrompts()[0]).toContain(REPORT);
    expect(m.reportPrompts()[0]).not.toContain(SAME_LENGTH);
    expect(rebuilds(m)).toEqual([]);
  });
});

describe("one process and an unchanged copy", () => {
  it("verifies its contents once, and again only when its folder changed", async () => {
    const { repo, m } = await onMain("once", "once");
    const { env, entry, copy, yaml } = copyOf(m, repo);
    const rt = openRuntime({ env, driverFactory: fakeDrivers().factory });
    try {
      await rt.source(entry);
      // An edit in the same process is seen: the folder changed, so the copy is verified again.
      editPrompt(copy, yaml);
      await rt.source(entry);
      expect(rebuilds(m)).toHaveLength(1);
      expect(readFileSync(yaml, "utf8")).toContain(REPORT);

      // Verifying the copy now would fail: git no longer holds the commit's factory.yaml.
      loseCommittedFactoryYaml(repo);
      for (let start = 0; start < 3; start += 1) await rt.source(entry);
      const use = await rt.use(entry);
      await use.done();
    } finally {
      await rt.close();
    }

    // Another process verifies the copy the first time it uses it, and so cannot read it now.
    const other = openRuntime({ env, driverFactory: fakeDrivers().factory });
    try {
      await expect(other.source(entry)).rejects.toThrow(
        "cannot read factory/factory.yaml of commit",
      );
    } finally {
      await other.close();
    }
  });

  it("verifies it once across the polls and task runs of ofs start", async () => {
    const { repo, m } = await onMain("polls", "polls");
    const ids: string[] = [];
    for (const request of ["first", "second"]) {
      const out = await m.run([
        "run",
        request,
        "--factory",
        "polls",
        "--detach",
      ]);
      expect(out.code, out.err).toBe(0);
      ids.push(taskIdFrom(out.out));
    }
    const { env, entry } = copyOf(m, repo);
    const rt = openRuntime({ env, driverFactory: fakeDrivers().factory });
    try {
      // The first read of a recorded task's source in this process verifies the copy.
      await rt.source(entry, present(ids[0], "a task"));
      loseCommittedFactoryYaml(repo);
      // A verification now would fail and set the tasks aside: they run, so none is made.
      const result = await runStartLoop(rt, { drain: true, retryDelayMs: 0 });
      expect(result.errors).toBe(0);
      const store = rt.store(entry);
      for (const id of ids)
        expect(store.getTask(id)?.status).toBe("waiting_gate");
    } finally {
      await rt.close();
    }
    expect(rebuilds(m)).toEqual([]);
  });
});

describe("a copy whose tree/ is a symbolic link", () => {
  it.skipIf(process.platform === "win32")(
    "is not used: it is rebuilt from git, so an edit behind the link is never run",
    async () => {
      const { repo, m } = await onMain("linked", "linked");
      const { copy, yaml } = copyOf(m, repo);
      // An identical folder elsewhere, put in place of tree/ by a link.
      const elsewhere = join(temp("linked-elsewhere"), "tree");
      cpSync(join(copy, "tree"), elsewhere, { recursive: true });
      rmSync(join(copy, "tree"), { recursive: true });
      symlinkSync(elsewhere, join(copy, "tree"));

      const task = await started(m);
      expect(lstatSync(join(copy, "tree")).isDirectory()).toBe(true);
      expect(rebuilds(m)[0]).toContain("tree/ is not a plain folder");
      // An edit of the folder the link pointed to reaches no task.
      editPrompt(
        elsewhere.replace(/tree$/, ""),
        join(elsewhere, "factory", "factory.yaml"),
      );
      const done = await m.run(["answer", task.gateId, "approve"]);
      expect(done.code, done.err).toBe(0);
      expect(m.reportPrompts()[0]).toContain(REPORT);
      expect(readFileSync(yaml, "utf8")).toContain(REPORT);
    },
  );
});

describe("a factory read from its working tree", () => {
  it("starts and resumes tasks without a copy, a check or a log of one", async () => {
    const repo = factoryRepo(temp("tree-repo"), "treed");
    const m = machine(temp, "tree", "treed");
    expect((await register(m, repo)).code).toBe(0);
    const task = await started(m);
    const done = await m.run(["answer", task.gateId, "approve"]);
    expect(done.code, done.err).toBe(0);
    expect(m.reportPrompts()[0]).toContain(REPORT);
    expect(existsSync(join(m.home, "factory-sources"))).toBe(false);
  });
});
