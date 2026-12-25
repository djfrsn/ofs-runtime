/**
 * A factory read from a branch, the cases of git itself (docs/config.md, 414 to 417):
 * what a commit may hold, replacement objects, a local branch named like a remote one, the
 * one ref a fetch may write, a change of source that would rename the factory, choosing a factory
 * by the repositories its branch declares, aliases, commands that stay offline, `ofs accept
 * --all`, the control room, and the bytes of the copy.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { factorySnapshotPath } from "../../src/exec/home.js";
import { readConfig } from "../../src/registry/config.js";
import { branchSourceProblem } from "../../src/exec/home.js";
import { selectFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type { FactoryMapResponse } from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
import { BESIDE } from "../helpers/beside.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import {
  EDITED,
  REPORT,
  commitEntry,
  editReport,
  expectVerified,
  factoryRepo,
  loseCommittedFactoryYaml,
  machine,
  register,
  started,
} from "./factory-source-helpers.js";
import {
  gitIn,
  makeRepo,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp("file");

/** The `repositories` line of a factory that drives `example-org/web`. */
const DECLARES_WEB = "repositories:\n  - owner: example-org\n    name: web";

/** Replaces `from` by `to` in the factory.yaml of `repo` and commits it. */
function editYaml(repo: string, from: string, to: string, message: string) {
  const file = join(repo, "factory", "factory.yaml");
  writeFileSync(file, readFileSync(file, "utf8").replace(from, to));
  gitIn(repo, "commit", "-q", "-am", message);
}

describe("what a branch's commit may hold", BESIDE, () => {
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
      '"factory/Notes.md" and "factory/notes.md" would be one file on a case-insensitive file system',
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

describe("a branch name and the fetch", BESIDE, () => {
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

describe("the registry", BESIDE, () => {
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
    editYaml(repo, "repositories: []", DECLARES_WEB, "declares a repository");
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

  it("fetches a remote-tracking branch before its declarations choose the factory of a new task", async () => {
    const upstream = factoryRepo(temp("choose-upstream"), "chosen");
    const local = join(temp("choose-local"), "clone");
    gitIn(upstream, "clone", "-q", upstream, local);
    const m = machine(temp, "choose", "chosen");
    expect((await register(m, local, "--branch", "origin/main")).code).toBe(0);
    // Upstream now declares the repository; the clone has not fetched it.
    editYaml(upstream, "repositories: []", DECLARES_WEB, "declares web");
    const checkout = makeRepo(
      temp("choose-web"),
      "https://github.com/example-org/web.git",
    );
    const env = personEnv({ OFS_HOME: m.home });
    await expect(selectFactory({ cwd: checkout, env })).rejects.toThrow(
      "no registered factory drives",
    );
    const run = await m.run(["run", "a change", "--detach"], checkout);
    expect(run.code, run.err).toBe(0);
    expect((await m.show(taskIdFrom(run.out))).factorySource?.commit).toBe(
      gitIn(upstream, "rev-parse", "main"),
    );
  });

  it("refuses an alias of a branch and a name git refuses", async () => {
    expect(branchSourceProblem("origin/HEAD")).toContain("not HEAD");
    expect(branchSourceProblem("topic.lock/release")).toBe(
      "is not a branch name",
    );
    expect(branchSourceProblem("origin/main")).toBeUndefined();
    const repo = factoryRepo(temp("alias-repo"), "aliased");
    gitIn(repo, "symbolic-ref", "refs/heads/alias", "refs/heads/main");
    const m = machine(temp, "alias", "aliased");
    const refused = await register(m, repo, "--branch", "alias");
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain("alias is an alias of main, not a branch");
  });
});

describe("commands that must not reach a remote", BESIDE, () => {
  it("ofs doctor --offline reads a remote-tracking branch as last fetched", async () => {
    const upstream = factoryRepo(temp("offline-upstream"), "offline");
    const local = join(temp("offline-local"), "clone");
    gitIn(upstream, "clone", "-q", upstream, local);
    const m = machine(temp, "offline", "offline");
    expect((await register(m, local, "--branch", "origin/main")).code).toBe(0);
    const before = gitIn(local, "rev-parse", "refs/remotes/origin/main");
    editReport(upstream, "upstream moves");
    const doctor = await m.run(["doctor", "--offline"]);
    expect(doctor.out).toContain("factory offline");
    expect(gitIn(local, "rev-parse", "refs/remotes/origin/main")).toBe(before);
  });
});

describe("ofs accept --all", BESIDE, () => {
  it("accepts nothing when the source of one of the tasks cannot be read", async () => {
    const repo = factoryRepo(temp("accept-repo"), "accepts");
    const m = machine(temp, "accept", "accepts");
    expect((await register(m, repo)).code).toBe(0);
    const tree = await started(m);
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const pinned = await started(m);
    const env = personEnv({ OFS_HOME: m.home });
    const entry = present(readConfig(env).factories[0], "the factory");
    // The working tree changed (the tree task would be accepted), and the pinned task's commit
    // can no longer be read (its digest cannot be read).
    editReport(repo);
    expect((await m.show(pinned.taskId)).factorySource?.commit).toBe(
      gitIn(repo, "rev-parse", "main"),
    );
    loseCommittedFactoryYaml(repo);

    const accepted = await m.run(["accept", "--all", "--factory", "accepts"]);
    expect(accepted.code).not.toBe(0);
    const runtime = openRuntime({ env });
    try {
      const store = runtime.store(entry);
      expect(store.eventsOf(tree.taskId, ["factory.accepted"])).toEqual([]);
    } finally {
      await runtime.close();
    }
  });
});

describe("the control room with a factory on a branch", BESIDE, () => {
  it("maps and lists the factory from its branch, and writes no copy of a commit", async () => {
    const repo = factoryRepo(temp("map-repo"), "mapped");
    gitIn(repo, "checkout", "-q", "-b", "with-repo");
    editYaml(repo, "repositories: []", DECLARES_WEB, "declares a repository");
    const m = machine(temp, "map", "mapped");
    expect((await register(m, repo, "--branch", "with-repo")).code).toBe(0);
    writeFileSync(join(repo, "factory", "factory.yaml"), "name: [broken\n");
    const env = personEnv({ OFS_HOME: m.home });
    const home = new ReadHome({ env });
    const server = await startAppServer({
      home,
      port: 0,
      webRoot: PAGE_ROOT,
      offsetMinutes: () => 0,
    });
    try {
      const entry = present(
        home.registered().find((e) => e.name === "mapped"),
        "the factory",
      );
      const mapOf = () =>
        json<FactoryMapResponse>(server.port, `/api/factory/${entry.id}`);
      const map = await mapOf();
      expect(map.blueprint).toBeDefined();
      expect(map.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      // The overview lists the branch's repositories, not the working tree's.
      expect(home.repositories(entry)).toEqual(["example-org/web"]);

      // The branch moves and no task was created on it: its commit is not copied yet.
      gitIn(repo, "checkout", "-q", "--", ".");
      editReport(repo, "a newer commit");
      const newer = gitIn(repo, "rev-parse", "HEAD");
      const moved = await mapOf();
      expect(moved.diagnostics.map((d) => d.code)).toContain("factory/source");
      expect(moved.diagnostics[0]?.message).toContain("not copied yet");
      expect(existsSync(factorySnapshotPath(entry.path, newer, env))).toBe(
        false,
      );
      expect(home.repositories(entry)).toEqual([]);
    } finally {
      await server.close();
      home.close();
    }
  });
});

describe(
  "what a factory's files look like when copied from a commit",
  BESIDE,
  () => {
    it("copies large, binary and empty files byte for byte, from a folder whose name starts with a space", async () => {
      const repo = temp("bytes-repo");
      gitIn(repo, "init", "-q", "-b", "main");
      const folder = join(repo, " spaced");
      writeFactory(folder, { name: "bytes", repositories: [] });
      // Larger than one chunk of git's output, with every byte value and line ends in it.
      const large = Buffer.alloc(300_000);
      for (let i = 0; i < large.length; i += 1) large[i] = (i * 31) % 256;
      writeFileSync(join(folder, "large.bin"), large);
      writeFileSync(join(folder, "empty.txt"), "");
      gitIn(repo, "add", ".");
      gitIn(repo, "commit", "-q", "-m", "the factory");
      const m = machine(temp, "bytes", "bytes");
      const registered = await m.run(["register", folder, "--branch", "main"]);
      expect(registered.code, registered.err).toBe(0);

      const env = personEnv({ OFS_HOME: m.home });
      const entry = present(readConfig(env).factories[0], "the factory");
      // The copy keeps the repository's layout: the factory's folder is ` spaced` in it.
      const copy = join(
        factorySnapshotPath(entry.path, gitIn(repo, "rev-parse", "main"), env),
        "tree",
        " spaced",
      );
      expect(readFileSync(join(copy, "large.bin")).equals(large)).toBe(true);
      expect(readFileSync(join(copy, "empty.txt"))).toHaveLength(0);
      expect(readFileSync(join(copy, "factory.yaml"), "utf8")).toBe(
        readFileSync(join(folder, "factory.yaml"), "utf8"),
      );
    });
  },
);
