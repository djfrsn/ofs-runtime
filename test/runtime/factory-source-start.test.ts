/**
 * `ofs start` with factories read from a branch (D-ref-2, D-ref-3): files that cannot run set
 * aside only the tasks on those files, and a finished task on a commit still gets the end steps
 * it owes when the copy of its commit is gone.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { factorySnapshotPath, taskWorkspacePath } from "../../src/exec/home.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  factoryRepo,
  machine,
  register,
  spoilKeepingSize,
  type Machine,
} from "./factory-source-helpers.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
} from "./helpers.js";

const temp = useTemp();

/** Queues a task of `m`'s factory without running it. */
async function queued(m: Machine, request: string): Promise<string> {
  const out = await m.run(["run", request, "--factory", m.name, "--detach"]);
  expect(out.code, out.err).toBe(0);
  return taskIdFrom(out.out);
}

describe("ofs start sets aside only the tasks on files that cannot run", () => {
  it("a commit whose copy does not validate holds back its tasks, not the working tree's", async () => {
    const repo = factoryRepo(temp("start-repo"), "starts");
    const m = machine(temp, "start", "starts");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const pinned = await queued(m, "pinned");
    const commit = gitIn(repo, "rev-parse", "main");
    const env = personEnv({ OFS_HOME: m.home });
    const entry = present(readConfig(env).factories[0], "the factory");
    // The copy of the pinned task's commit no longer validates (and still looks whole).
    spoilKeepingSize(
      join(
        factorySnapshotPath(entry.path, commit, env),
        "tree",
        "factory",
        "factory.yaml",
      ),
    );
    expect((await register(m, repo, "--worktree")).code).toBe(0);
    const tree = await queued(m, "tree");

    const drained = await m.run(["start", "--drain"]);
    expect(drained.out).toContain(
      `skipping factory starts (${entry.id}), its tasks on commit ${commit.slice(0, 12)}:`,
    );
    expect((await m.show(tree)).status).toBe("waiting_gate");
    expect((await m.show(pinned)).status).toBe("queued");
  });

  it("a working tree that does not validate holds back its tasks, not a commit's, with one slot", async () => {
    const repo = factoryRepo(temp("tree-repo"), "trees");
    const m = machine(temp, "tree", "trees");
    expect((await register(m, repo)).code).toBe(0);
    const tree = await queued(m, "tree");
    expect((await register(m, repo, "--branch", "main")).code).toBe(0);
    const pinned = await queued(m, "pinned");
    const env = personEnv({ OFS_HOME: m.home });
    updateConfig(env, (config) => {
      config.limits.parallelRuns = 1;
    });
    // An edit caught half-way: the working tree's factory does not validate.
    writeFileSync(join(repo, "factory", "factory.yaml"), "name: [broken\n");

    const drained = await m.run(["start", "--drain"]);
    expect(drained.out).toContain("its tasks on the working tree:");
    expect((await m.show(pinned)).status).toBe("waiting_gate");
    expect((await m.show(tree)).status).toBe("queued");
  });
});

/** A factory with one stage and two `x-ofs.finally` steps that each append a line to `order`. */
function writeFinallyFactory(dir: string): void {
  mkdirSync(join(dir, "workers/foreman"), { recursive: true });
  writeFileSync(
    join(dir, "factory.yaml"),
    `schemaVersion: "0.2.0"
name: owed
repositories: []
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  start:
    to: work
  x-ofs:
    finally:
      - name: first
        shell: sh
        command: printf 'first\\n' >> order
      - name: second
        shell: sh
        command: printf 'second\\n' >> order
  stages:
    work:
      worker: foreman
      prompt: Do the work.
      outputs: A summary.
      to: end
`,
  );
  writeFileSync(
    join(dir, "workers/foreman/worker.md"),
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
}

describe("ofs start and the end steps of a finished task on a commit", () => {
  it.each([
    ["the whole copy", ""],
    ["the copy's factory.yaml", join("tree", "factory", "factory.yaml")],
  ])(
    "copies the commit again when %s is gone, and runs the steps the end owes",
    async (_what, removed) => {
      const repo = temp("owed-repo");
      gitIn(repo, "init", "-q", "-b", "main");
      writeFinallyFactory(join(repo, "factory"));
      gitIn(repo, "add", ".");
      gitIn(repo, "commit", "-q", "-m", "the factory");
      const home = temp("owed-home");
      const env = personEnv({ OFS_HOME: home });
      await registerFactory(join(repo, "factory"), {
        env,
        source: { branch: "main" },
      });
      const entry = present(readConfig(env).factories[0], "the factory");

      // The task ends with no step run, as if the process had died at its end.
      const rt = openRuntime({ env, driverFactory: fakeDrivers().factory });
      let taskId: string;
      let workspace: string;
      try {
        const read = await rt.source(entry);
        const prepared = await rt.prepare(entry, read);
        const bare: EffectiveFactory = { ...prepared.effective };
        if (bare.blueprint) bare.blueprint = { ...bare.blueprint, ext: {} };
        const executor = new Executor({
          factory: bare,
          factoryDigest: prepared.executor.digest,
          store: prepared.store,
          driver: new FakeAgent(
            scriptTable([
              {
                kind: "stage",
                stage: "work",
                reply: reply.done({ summary: "done" }),
              },
            ]),
            { sessions: prepared.store.sessions },
          ),
        });
        taskId = executor.createTask("Do it.", {
          factorySource: read.record,
        }).id;
        expect((await executor.run(taskId)).status).toBe("completed");
        workspace = taskWorkspacePath(prepared.store.paths, taskId);
      } finally {
        await rt.close();
      }
      const commit = gitIn(repo, "rev-parse", "main");
      rmSync(join(factorySnapshotPath(entry.path, commit, env), removed), {
        recursive: true,
        force: true,
      });

      const drained = await cli(["start", "--drain"], {
        home,
        cwd: home,
        driverFactory: fakeDrivers().factory,
        env: {},
        interactive: true,
      });
      expect(drained.code, drained.err).toBe(0);
      expect(readFileSync(join(workspace, "order"), "utf8")).toBe(
        "first\nsecond\n",
      );
    },
  );
});
