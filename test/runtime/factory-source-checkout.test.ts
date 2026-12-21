/**
 * A factory read from a branch, and what the person's checkout and registry do around it
 * (docs/config.md, D-ref-4): a checkout without the factory's folder, a branch that renames the
 * factory, the commit a selection read, two folders one file system takes for one, and
 * `ofs accept --all` beside another process.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { acceptFactory } from "../../src/exec/factory-accept.js";
import { readConfig } from "../../src/registry/config.js";
import { startTask } from "../../src/runtime/api.js";
import { acceptFactoryChanges } from "../../src/runtime/human.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  commitEntry,
  editReport,
  factoryRepo,
  machine,
  register,
  started,
} from "./factory-source-helpers.js";
import { gitIn, personEnv, present, useTemp } from "./helpers.js";

const temp = useTemp();

describe("the person's checkout", () => {
  it("creates a task from the branch while the checkout is on a branch without the factory's folder", async () => {
    const repo = factoryRepo(temp("away-repo"), "away");
    const m = machine(temp, "away", "away");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const main = gitIn(repo, "rev-parse", "main");
    gitIn(repo, "checkout", "-q", "-b", "elsewhere");
    gitIn(repo, "rm", "-q", "-r", "factory");
    gitIn(repo, "commit", "-q", "-m", "no factory here");

    const task = await started(m);
    const shown = await m.show(task.taskId);
    expect(shown.status).toBe("waiting_gate");
    expect(shown.factorySource?.commit).toBe(main);
  });

  it("refuses to register again a factory whose branch now names it differently", async () => {
    const repo = factoryRepo(temp("moved-repo"), "kept");
    const m = machine(temp, "moved", "kept");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const file = join(repo, "factory", "factory.yaml");
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace("name: kept", "name: other"),
    );
    gitIn(repo, "commit", "-q", "-am", "renamed on the branch");

    const again = await register(m, repo);
    expect(again.code).not.toBe(0);
    expect(again.err).toContain(
      "the factory read from branch main is named other, but",
    );
    expect(again.err).toContain("cannot rename it");
    const env = personEnv({ OFS_HOME: m.home });
    expect(readConfig(env).factories.map((f) => f.name)).toEqual(["kept"]);
  });

  it("refuses two folders that one case-insensitive file system takes for one", async () => {
    const repo = factoryRepo(temp("folders-repo"), "folders");
    gitIn(repo, "checkout", "-q", "-b", "folders");
    commitEntry(repo, "factory/notes/a.md", "100644", "a");
    commitEntry(repo, "factory/Notes/b.md", "100644", "b");
    const m = machine(temp, "folders", "folders");
    const refused = await register(m, repo, "--branch", "folders");
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain(
      '"Notes" and "notes" would be one folder on a case-insensitive file system',
    );
  });
});

describe("a new task and the commit its factory was chosen at", () => {
  it("is created on the commit a selection read, not on the branch as it is later", async () => {
    const repo = factoryRepo(temp("chosen-repo"), "chosen");
    const m = machine(temp, "chosen", "chosen");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const chosen = gitIn(repo, "rev-parse", "main");
    // The branch moves after the selection read it.
    editReport(repo, "a later commit");

    const env = personEnv({ OFS_HOME: m.home });
    const entry = present(readConfig(env).factories[0], "the factory");
    const runtime = openRuntime({ env });
    try {
      const created = await startTask(runtime, {
        request: "a change",
        factory: entry.id,
        detach: true,
        fetched: new Map([[entry.id, { commit: chosen }]]),
      });
      expect((await m.show(created.task.id)).factorySource?.commit).toBe(
        chosen,
      );
    } finally {
      await runtime.close();
    }
  });
});

describe("ofs accept --all beside another process", () => {
  it("leaves a task another process accepted meanwhile and accepts the rest", async () => {
    const repo = factoryRepo(temp("race-repo"), "races");
    const m = machine(temp, "race", "races");
    expect((await register(m, repo)).code).toBe(0);
    const first = await started(m);
    const second = await started(m);
    editReport(repo);

    const env = personEnv({ OFS_HOME: m.home });
    const runtime = openRuntime({ env });
    try {
      const entry = runtime.factory("races");
      const store = runtime.store(entry);
      const digest = await runtime.freshDigest(entry);
      // Another process accepts the first task while this one reads the sources.
      const read = runtime.source.bind(runtime);
      let raced = false;
      runtime.source = async (...args) => {
        if (!raced && args[1] === second.taskId) {
          raced = true;
          acceptFactory(store, first.taskId, digest, { by: "human" });
        }
        return read(...args);
      };
      const accepted = await acceptFactoryChanges(runtime, entry);
      expect(accepted.map((a) => a.task.id)).toEqual([second.taskId]);
      expect(store.eventsOf(first.taskId, ["factory.accepted"])).toHaveLength(
        1,
      );
    } finally {
      await runtime.close();
    }
  });
});
