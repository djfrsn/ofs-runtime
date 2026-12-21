/**
 * A factory read from a branch, the cases of git itself (docs/config.md, D-ref-1 to D-ref-4):
 * what a commit may hold, replacement objects, a local branch named like a remote one, the
 * one ref a fetch may write, a change of source that would rename the factory, choosing a factory
 * by the repositories its branch declares, `ofs start` with a task whose commit cannot run, and
 * the control room's map.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { factorySnapshotPath } from "../../src/exec/home.js";
import { selectFactory } from "../../src/registry/registry.js";
import { taskFactoryRoot } from "../../src/runtime/finally.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type { FactoryMapResponse } from "../../src/ui/server/api-types.js";
import { startUiServer } from "../../src/ui/server/server.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import {
  EDITED,
  REPORT,
  commitEntry,
  editReport,
  expectVerified,
  factoryRepo,
  machine,
  register,
  started,
} from "./factory-source-helpers.js";
import { gitIn, makeRepo, personEnv, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();

/** Replaces `from` by `to` in the factory.yaml of `repo` and commits it. */
function editYaml(repo: string, from: string, to: string, message: string) {
  const file = join(repo, "factory", "factory.yaml");
  writeFileSync(file, readFileSync(file, "utf8").replace(from, to));
  gitIn(repo, "commit", "-q", "-am", message);
}

describe("what a branch's commit may hold", () => {
  it("refuses a symbolic link and two names one case-insensitive file system takes for one", async () => {
    const repo = factoryRepo(temp("odd-repo"), "odd");
    gitIn(repo, "checkout", "-q", "-b", "links");
    commitEntry(repo, "factory/prompt.md", "120000", "factory.yaml");
    gitIn(repo, "checkout", "-q", "-b", "cases", "main");
    commitEntry(repo, "factory/Notes.md", "100644", "one");
    commitEntry(repo, "factory/notes.md", "100644", "two");
    const m = machine(temp, "odd", "odd");

    const link = await register(m, repo, "--branch", "links");
    expect(link.code).not.toBe(0);
    expect(link.err).toContain("prompt.md is a symbolic link");
    const cases = await register(m, repo, "--branch", "cases");
    expect(cases.code).not.toBe(0);
    expect(cases.err).toContain(
      '"Notes.md" and "notes.md" would be one file on a case-insensitive file system',
    );
  });

  it("reads the commit's own files, not an object that replaces it", async () => {
    const repo = factoryRepo(temp("replaced-repo"), "replaced");
    const original = gitIn(repo, "rev-parse", "main");
    gitIn(repo, "checkout", "-q", "-b", "other");
    editReport(repo, "another prompt");
    const other = gitIn(repo, "rev-parse", "other");
    gitIn(repo, "checkout", "-q", "main");
    gitIn(repo, "replace", original, other);
    const m = machine(temp, "replaced", "replaced");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);

    const task = await started(m);
    expect((await m.show(task.taskId)).factorySource?.commit).toBe(original);
    const done = await m.run(["answer", task.gateId, "approve"]);
    expect(done.code, done.err).toBe(0);
    expect(m.reportPrompts()[0]).toContain(REPORT);
    expect(m.reportPrompts()[0]).not.toContain(EDITED);
  });
});

describe("a branch name and the fetch", () => {
  it("reads a local branch before a remote-tracking one, and the fetch writes only its own ref", async () => {
    const upstream = factoryRepo(temp("names-upstream"), "names");
    const local = join(temp("names-local"), "clone");
    gitIn(upstream, "clone", "-q", upstream, local);
    // A local branch whose name starts with the remote's.
    gitIn(local, "checkout", "-q", "-b", "origin/feature");
    editReport(local, "on a local branch");
    const feature = gitIn(local, "rev-parse", "HEAD");
    gitIn(local, "checkout", "-q", "main");
    const m = machine(temp, "names", "names");
    expect((await register(m, local, "--branch", "origin/feature")).code).toBe(
      0,
    );
    const onLocal = await started(m);
    expect((await m.show(onLocal.taskId)).factorySource).toEqual({
      source: "branch",
      branch: "origin/feature",
      commit: feature,
    });

    // A configured mapping that would also write a local branch is not followed.
    gitIn(
      local,
      "config",
      "--add",
      "remote.origin.fetch",
      "+refs/heads/main:refs/heads/mirror-main",
    );
    editReport(upstream, "upstream moves");
    expect((await register(m, local, "--branch", "origin/main")).code).toBe(0);
    const fetched = await started(m);
    expect((await m.show(fetched.taskId)).factorySource?.commit).toBe(
      gitIn(upstream, "rev-parse", "main"),
    );
    expect(gitIn(local, "for-each-ref", "refs/heads/mirror-main")).toBe("");
    await expectVerified(m, fetched.taskId);
  });
});

describe("the registry", () => {
  it("refuses a change of the source that would rename the factory", async () => {
    const repo = factoryRepo(temp("rename-repo"), "kept");
    gitIn(repo, "checkout", "-q", "-b", "renamed");
    editYaml(repo, "name: kept", "name: another", "renamed");
    gitIn(repo, "checkout", "-q", "main");
    const m = machine(temp, "rename", "kept");
    expect((await register(m, repo)).code).toBe(0);
    const refused = await register(m, repo, "--branch", "renamed");
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain(
      "the factory read from branch renamed is named another, but",
    );
    expect(refused.err).toContain("cannot rename it");
    expect((await m.run(["list"])).out).toContain("  source: the working tree");
  });

  it("chooses a factory by the repositories its branch declares", async () => {
    const repo = factoryRepo(temp("declares-repo"), "declares");
    gitIn(repo, "checkout", "-q", "-b", "with-repo");
    editYaml(
      repo,
      "repositories: []",
      "repositories:\n  - owner: example-org\n    name: web",
      "declares a repository",
    );
    gitIn(repo, "checkout", "-q", "main");
    const m = machine(temp, "declares", "declares");
    expect((await register(m, repo, "--branch", "with-repo")).code).toBe(0);
    const checkout = makeRepo(
      temp("web"),
      "https://github.com/example-org/web.git",
    );
    const chosen = await selectFactory({
      cwd: checkout,
      env: personEnv({ OFS_HOME: m.home }),
    });
    expect(chosen.name).toBe("declares");
  });
});

describe("ofs start and the control room with a factory on a branch", () => {
  it("backs off only a task whose commit cannot run, and reads end steps from each task's source", async () => {
    const repo = factoryRepo(temp("start-repo"), "starts");
    const m = machine(temp, "start", "starts");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const queued = await m.run([
      "run",
      "pinned",
      "--factory",
      "starts",
      "--detach",
    ]);
    expect(queued.code, queued.err).toBe(0);
    const pinned = taskIdFrom(queued.out);
    const commit = gitIn(repo, "rev-parse", "main");
    const snapshot = factorySnapshotPath(
      join(repo, "factory"),
      commit,
      personEnv({ OFS_HOME: m.home }),
    );
    // The copy of the pinned task's commit no longer validates.
    writeFileSync(join(snapshot, "factory.yaml"), "name: [not valid\n");

    expect((await register(m, repo, "--worktree")).code).toBe(0);
    const other = await m.run([
      "run",
      "tree",
      "--factory",
      "starts",
      "--detach",
    ]);
    const tree = taskIdFrom(other.out);

    const runtime = openRuntime({ env: personEnv({ OFS_HOME: m.home }) });
    try {
      const entry = runtime.factory("starts");
      const store = runtime.store(entry);
      expect(taskFactoryRoot(entry, store, pinned, runtime.env)).toBe(snapshot);
      expect(taskFactoryRoot(entry, store, tree, runtime.env)).toBe(entry.path);
    } finally {
      await runtime.close();
    }

    const drained = await m.run(["start", "--drain"]);
    expect(drained.out).toContain(`starts ${pinned} cannot run`);
    expect(drained.out).not.toContain("skipping factory");
    expect((await m.show(tree)).status).toBe("waiting_gate");
    expect((await m.show(pinned)).status).toBe("queued");
  });

  it("maps the factory from its branch, not from the working tree", async () => {
    const repo = factoryRepo(temp("map-repo"), "mapped");
    const m = machine(temp, "map", "mapped");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    writeFileSync(join(repo, "factory", "factory.yaml"), "name: [broken\n");
    const home = new ReadHome({ env: personEnv({ OFS_HOME: m.home }) });
    const server = await startUiServer({
      home,
      port: 0,
      webRoot: PAGE_ROOT,
      offsetMinutes: () => 0,
    });
    try {
      const entry = home.registered().find((e) => e.name === "mapped");
      const map = await json<FactoryMapResponse>(
        server.port,
        `/api/factory/${entry?.id ?? ""}`,
      );
      expect(map.blueprint).toBeDefined();
      expect(map.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    } finally {
      await server.close();
      home.close();
    }
  });
});
