/**
 * A factory read from a branch, and what the person's checkout and registry do around it
 * (docs/config.md, 417): a checkout without the factory's folder, a branch that renames the
 * factory, the commit a selection read, two folders one file system takes for one, and
 * `ofs accept --all` beside another process.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { acceptFactory } from "../../src/exec/factory-accept.js";
import { startTaskTool } from "../../src/mcp/tools.js";
import { readConfig, updateConfig } from "../../src/registry/config.js";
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
import { gitIn, makeRepo, personEnv, useTemp } from "./helpers.js";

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
      '"factory/Notes" and "factory/notes" would be one folder on a case-insensitive file system',
    );
  });
});

describe("a new task and the commit its factory was chosen at", () => {
  it.each(["startTask", "start_task"])(
    "%s chooses the factory and creates the task on one commit and one setting, while the branch and the setting move",
    async (via) => {
      const upstream = factoryRepo(temp(`${via}-upstream`), "chosen");
      const file = join(upstream, "factory", "factory.yaml");
      writeFileSync(
        file,
        readFileSync(file, "utf8").replace(
          "repositories: []",
          "repositories:\n  - owner: example-org\n    name: web",
        ),
      );
      gitIn(upstream, "commit", "-q", "-am", "declares web");
      const local = join(temp(`${via}-local`), "clone");
      gitIn(upstream, "clone", "-q", upstream, local);
      const m = machine(temp, via, "chosen");
      expect((await register(m, local, "--branch", "origin/main")).code).toBe(
        0,
      );
      // Upstream moves before the task is created: the selection fetches this commit.
      editReport(upstream, "fetched by the selection");
      const chosen = gitIn(upstream, "rev-parse", "main");
      const checkout = makeRepo(
        temp(`${via}-web`),
        "https://github.com/example-org/web.git",
      );
      const env = personEnv({ OFS_HOME: m.home });
      const runtime = openRuntime({ env, cwd: checkout });
      // Between the choice and the creation, upstream moves again and the setting changes.
      const read = runtime.source.bind(runtime);
      let moved = false;
      runtime.source = async (...args) => {
        if (!moved) {
          moved = true;
          gitIn(upstream, "commit", "-q", "--allow-empty", "-m", "later");
          updateConfig(env, (c) => {
            for (const f of c.factories) delete f.source;
          });
        }
        return read(...args);
      };
      try {
        const id =
          via === "startTask"
            ? (await startTask(runtime, { request: "a change", detach: true }))
                .task.id
            : (
                await startTaskTool(
                  {
                    runtime,
                    autoStart: {
                      cliEntry: "fake-cli-entry.js",
                      spawn: () => ({}),
                    },
                  },
                  { name: "Change it", request: "a change", cwd: checkout },
                )
              ).task.taskId;
        expect(moved).toBe(true);
        expect((await m.show(id)).factorySource).toEqual({
          source: "branch",
          branch: "origin/main",
          commit: chosen,
        });
      } finally {
        await runtime.close();
      }
    },
  );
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
