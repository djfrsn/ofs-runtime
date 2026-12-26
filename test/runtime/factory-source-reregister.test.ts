// @module-tag protection
/**
 * Unregistering a factory and registering it again (426): its store stays under the
 * same id, so an agent may not remove a factory whose store holds tasks, nor register the path
 * again with another source than its tasks were started from. A person may, and a folder that was
 * never registered stays open to an agent. The commands run as `ofs` runs them.
 */
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { factoryPaths } from "../../src/exec/home.js";
import { Store } from "../../src/exec/store.js";
import { readConfig } from "../../src/registry/config.js";
import {
  factoryRepo,
  machine,
  register,
  started,
  type Machine,
} from "./factory-source-helpers.js";
import { cli, personEnv, useTemp } from "./helpers.js";

const temp = useTemp();

/** `ofs` as a coding agent runs it: the agent marker set. */
function asAgent(m: Machine, ...args: string[]) {
  return cli(args, { home: m.home, cwd: m.home, env: { CLAUDECODE: "1" } });
}

/** The registry entries and the store's tasks and their events, to see that nothing changed. */
function state(m: Machine, path: string, taskId: string) {
  const env = personEnv({ OFS_HOME: m.home });
  const store = Store.openReadOnly(
    factoryPaths({ name: m.name, root: realpathSync(path) }, env),
  );
  try {
    return {
      factories: readConfig(env).factories,
      tasks: store.listTasks(),
      events: store.events(taskId),
    };
  } finally {
    store.close();
  }
}

/** A factory read from `main`, registered by a person, with one task started on it. */
async function withTask(prefix: string, name: string) {
  const repo = factoryRepo(temp(`${prefix}-repo`), name);
  const m = machine(temp, prefix, name);
  expect((await register(m, repo, "--branch", "main")).code).toBe(0);
  const { taskId } = await started(m);
  return { repo, m, taskId, path: join(repo, "factory") };
}

describe("an agent and a factory whose store holds tasks", () => {
  it("may not unregister it", async () => {
    const { m, taskId, path } = await withTask("unreg", "kept");
    const before = state(m, path, taskId);

    const refused = await asAgent(m, "unregister", "kept");
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("refusing to unregister factory kept (");
    expect(refused.err).toContain("run the command in your own terminal");
    expect(state(m, path, taskId)).toEqual(before);
  });

  it("may not register the path again with another source", async () => {
    const { m, taskId, path } = await withTask("other", "pinned");
    const before = state(m, path, taskId);

    const refused = await asAgent(m, "register", path, "--worktree");
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(
      "refusing to change where factory pinned is read from",
    );
    expect(state(m, path, taskId)).toEqual(before);
  });

  it("may not register it again with another source once a person unregistered it", async () => {
    const { m, taskId, path } = await withTask("again", "again");
    expect((await m.run(["unregister", "again"])).code).toBe(0);
    const before = state(m, path, taskId);

    // Without a flag the folder is registered on its working tree; its tasks ran on main.
    for (const flags of [[], ["--worktree"]]) {
      const refused = await asAgent(m, "register", path, ...flags);
      expect(refused.code).toBe(2);
      expect(refused.err).toContain(
        "refusing to change where factory again is read from",
      );
    }
    expect(state(m, path, taskId)).toEqual(before);
    expect(before.factories).toEqual([]);

    // The source its tasks were started from changes nothing a person must decide.
    const same = await asAgent(m, "register", path, "--branch", "main");
    expect(same.code, same.err).toBe(0);
  });

  it("refuses a script without an interactive terminal too", async () => {
    const { m } = await withTask("script", "scripted");
    const refused = await cli(["unregister", "scripted"], {
      home: m.home,
      cwd: m.home,
      interactive: false,
    });
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("not an interactive terminal");
  });
});

describe("a person and a factory whose store holds tasks", () => {
  it("unregisters it and registers it again with another source", async () => {
    const { m, taskId, path } = await withTask("person", "personal");
    const un = await m.run(["unregister", "personal"]);
    expect(un.code, un.err).toBe(0);
    const again = await m.run(["register", path, "--worktree"]);
    expect(again.code, again.err).toBe(0);
    const env = personEnv({ OFS_HOME: m.home });
    expect(readConfig(env).factories[0]?.source).toBeUndefined();
    // The store and its task are the same ones.
    expect((await m.show(taskId)).status).toBe("waiting_gate");
    const back = await m.run(["register", path, "--branch", "main"]);
    expect(back.code, back.err).toBe(0);
  });
});

describe("an agent and a folder that was never registered", () => {
  it("registers it, on its working tree or on a branch", async () => {
    const tree = factoryRepo(temp("fresh-tree-repo"), "fresh");
    const branch = factoryRepo(temp("fresh-branch-repo"), "branched");
    const m = machine(temp, "fresh", "fresh");
    const env = personEnv({ OFS_HOME: m.home });

    const plain = await asAgent(m, "register", join(tree, "factory"));
    expect(plain.code, plain.err).toBe(0);
    const onBranch = await asAgent(
      m,
      "register",
      join(branch, "factory"),
      "--branch",
      "main",
    );
    expect(onBranch.code, onBranch.err).toBe(0);
    expect(readConfig(env).factories.map((f) => f.name)).toEqual([
      "fresh",
      "branched",
    ]);
    // No store was made for them.
    for (const f of readConfig(env).factories)
      expect(
        existsSync(factoryPaths({ name: f.name, root: f.path }, env).stateDb),
      ).toBe(false);
  });
});
