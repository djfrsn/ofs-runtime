// @module-tag protection
/**
 * A factory read from a branch and the rest of its repository (docs/config.md, 414, 417):
 * the component folders it names beside it, a checkout that does not hold its folder, a partial
 * clone read offline, names that are not UTF-8, why a branch could not be read when a factory is
 * chosen, and who may change where a factory is read from.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { factorySnapshotPath } from "../../src/exec/home.js";
import { readConfig } from "../../src/registry/config.js";
import { selectFactory } from "../../src/registry/registry.js";
import { RecentMap } from "../../src/runtime/recent-map.js";
import {
  factoryRepo,
  machine,
  register,
  started,
} from "./factory-source-helpers.js";
import {
  cli,
  gitIn,
  makeRepo,
  personEnv,
  present,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

describe("the rest of the factory's repository", () => {
  it("copies the folders its x-ofs.sources names beside it, at the same commit, and no other", async () => {
    const repo = temp("sources-repo");
    gitIn(repo, "init", "-q", "-b", "main");
    writeFactory(join(repo, "factory"), {
      name: "sourced",
      repositories: [],
      factoryExtra: "x-ofs:\n  sources:\n    - path: ../components\n",
    });
    mkdirSync(join(repo, "components", "workers"), { recursive: true });
    writeFileSync(join(repo, "components", "workers", "note.md"), "kept\n");
    mkdirSync(join(repo, "other"));
    writeFileSync(join(repo, "other", "unrelated.md"), "left out\n");
    gitIn(repo, "add", ".");
    gitIn(repo, "commit", "-q", "-m", "a factory and its components");
    const m = machine(temp, "sources", "sourced");
    const registered = await register(m, repo, "--branch", "main");
    expect(registered.code, registered.err).toBe(0);

    const env = personEnv({ OFS_HOME: m.home });
    const entry = present(readConfig(env).factories[0], "the factory");
    const copy = join(
      factorySnapshotPath(entry.path, gitIn(repo, "rev-parse", "main"), env),
      "tree",
    );
    expect(existsSync(join(copy, "factory", "factory.yaml"))).toBe(true);
    expect(existsSync(join(copy, "components", "workers", "note.md"))).toBe(
      true,
    );
    expect(existsSync(join(copy, "other"))).toBe(false);
  });

  it("registers a factory whose folder only its branch holds, and refuses that for the working tree", async () => {
    const repo = factoryRepo(temp("elsewhere-repo"), "elsewhere");
    gitIn(repo, "checkout", "-q", "-b", "topic");
    gitIn(repo, "checkout", "-q", "main");
    gitIn(repo, "rm", "-q", "-r", "factory");
    gitIn(repo, "commit", "-q", "-m", "not on main");
    const m = machine(temp, "elsewhere", "elsewhere");
    const tree = await register(m, repo);
    expect(tree.code).not.toBe(0);
    expect(tree.err).toContain("is not a directory");
    const branch = await register(m, repo, "--branch", "topic");
    expect(branch.code, branch.err).toBe(0);
    const task = await started(m);
    expect((await m.show(task.taskId)).factorySource?.commit).toBe(
      gitIn(repo, "rev-parse", "topic"),
    );
  });

  it("reads the branch while the checkout holds a file where the factory's folder is", async () => {
    const repo = factoryRepo(temp("file-repo"), "filed");
    const m = machine(temp, "file", "filed");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const main = gitIn(repo, "rev-parse", "main");
    gitIn(repo, "checkout", "-q", "-b", "a-file");
    gitIn(repo, "rm", "-q", "-r", "factory");
    writeFileSync(join(repo, "factory"), "a file, not a folder\n");
    gitIn(repo, "add", "factory");
    gitIn(repo, "commit", "-q", "-m", "a file in its place");

    const task = await started(m);
    expect((await m.show(task.taskId)).factorySource?.commit).toBe(main);
  });
});

describe("names and objects git may not have", () => {
  it("refuses a file name that is not valid UTF-8", async () => {
    const repo = factoryRepo(temp("bytes-name-repo"), "named");
    gitIn(repo, "checkout", "-q", "-b", "odd-name");
    const scratch = join(repo, ".git", "scratch-blob");
    writeFileSync(scratch, "text\n");
    const blob = gitIn(repo, "hash-object", "-w", scratch);
    execFileSync("git", ["-C", repo, "update-index", "--index-info"], {
      input: Buffer.concat([
        Buffer.from(`100644 ${blob}\tfactory/bad`),
        Buffer.from([0xff, 0xfe]),
        Buffer.from(".md\n"),
      ]),
    });
    gitIn(repo, "commit", "-q", "-m", "a name that is not UTF-8");
    const m = machine(temp, "bytes-name", "named");
    const refused = await register(m, repo, "--branch", "odd-name");
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain("is not a valid UTF-8 file name");
  });

  it("ofs doctor --offline fetches no object a partial clone lacks", async () => {
    const upstream = factoryRepo(temp("partial-upstream"), "partial");
    gitIn(upstream, "config", "uploadpack.allowfilter", "true");
    gitIn(upstream, "config", "uploadpack.allowanysha1inwant", "true");
    const local = join(temp("partial-local"), "clone");
    gitIn(
      upstream,
      "clone",
      "-q",
      "--no-local",
      "--filter=blob:none",
      upstream,
      local,
    );
    const m = machine(temp, "partial", "partial");
    expect((await register(m, local, "--branch", "origin/main")).code).toBe(0);
    const file = join(upstream, "factory", "factory.yaml");
    writeFileSync(file, `# a new blob\n${readFileSync(file, "utf8")}`);
    gitIn(upstream, "commit", "-q", "-am", "upstream moves");
    gitIn(local, "fetch", "-q", "origin");
    const blob = gitIn(local, "rev-parse", "origin/main:factory/factory.yaml");

    const doctor = await m.run(["doctor", "--offline"]);
    expect(`${doctor.out}${doctor.err}`).toContain(
      "a partial clone fetches missing files only online",
    );
    expect(hasObject(local, blob)).toBe(false);
  });
});

describe("choosing a factory by what its branch declares", () => {
  it("says why a branch could not be read when no factory drives the checkout", async () => {
    const repo = factoryRepo(temp("gone-repo"), "gone");
    gitIn(repo, "branch", "topic");
    const m = machine(temp, "gone", "gone");
    expect((await register(m, repo, "--branch", "topic")).code).toBe(0);
    gitIn(repo, "branch", "-q", "-D", "topic");
    const checkout = makeRepo(
      temp("gone-web"),
      "https://github.com/example-org/web.git",
    );
    const env = personEnv({ OFS_HOME: m.home });
    await expect(selectFactory({ cwd: checkout, env })).rejects.toThrow(
      /no registered factory drives[\s\S]*not read: factory gone: source\.branch is topic[\s\S]*has no branch topic/,
    );
  });
});

describe("who changes where a factory is read from", () => {
  it("refuses a change of the source inside a coding agent, and lets it register as it is", async () => {
    const repo = factoryRepo(temp("guarded-repo"), "guarded");
    const m = machine(temp, "guarded", "guarded");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const path = join(repo, "factory");
    const agent = (...flags: string[]) =>
      cli(["register", path, ...flags], {
        home: m.home,
        cwd: m.home,
        env: { CLAUDECODE: "1" },
      });

    const refused = await agent("--worktree");
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain(
      "refusing to change where factory guarded is read from",
    );
    expect((await agent("--branch", "other")).code).not.toBe(0);
    const env = personEnv({ OFS_HOME: m.home });
    expect(readConfig(env).factories[0]?.source).toEqual({ branch: "main" });
    // Registering it again as it is changes nothing a person must decide.
    const same = await agent();
    expect(same.code, same.err).toBe(0);
    const scripted = await cli(["register", path, "--worktree"], {
      home: m.home,
      cwd: m.home,
      interactive: false,
    });
    expect(scripted.code).not.toBe(0);
    expect(scripted.err).toContain("not an interactive terminal");
  });
});

describe("a cache of the most recently used entries", () => {
  it("forgets the least recently used beyond its limit", () => {
    const map = new RecentMap<string, number>(2);
    map.set("a", 1);
    map.set("b", 2);
    expect(map.get("a")).toBe(1);
    map.set("c", 3);
    expect(map.size).toBe(2);
    expect(map.get("b")).toBeUndefined();
    expect(map.get("a")).toBe(1);
    expect(map.get("c")).toBe(3);
  });
});

/** Whether the repository holds the object, without fetching it. */
function hasObject(repo: string, id: string): boolean {
  try {
    execFileSync("git", ["-C", repo, "cat-file", "-e", id], {
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}
