/**
 * `x-ofs.setup`: the steps the runtime runs once per task, after it prepared the task's workspace
 * and before the first stage (docs/execution.md). A step that does not succeed ends the setup and
 * fails the task; the log says a step ran, so a later run of the task runs none again.
 *
 * Deterministic: the steps are `sh` one-liners in a scratch `OFS_HOME`, each appending a line to a
 * file of the task's workspace, so a test reads which ran and in what order. The store's clock is
 * injected, so the durations the log shows are fixed.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { answerGate } from "../../src/exec/gates.js";
import { taskWorkspacePath } from "../../src/exec/home.js";
import { retryTask } from "../../src/exec/interventions.js";
import { renderLogText } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import { checkFinally } from "../../src/load/xofs-finally.js";
import type { EffectiveFactory, JsonObject } from "../../src/model/types.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** A step that appends `<name>` to `order` in the folder it runs in. */
function step(name: string, extra: JsonObject = {}): JsonObject {
  return {
    name,
    shell: "sh",
    command: `printf '%s\\n' ${name} >> order`,
    ...extra,
  };
}

/** A finally step that appends `finally:<status>` to `order`. */
const FINALLY = {
  name: "notify",
  shell: "sh",
  command: `printf 'finally:%s\\n' "$OFS_TASK_STATUS" >> order`,
};

/**
 * `implement` -> `ship`, whose gate is answered `ship` or `rework`; `rework` sends the task back
 * to `implement`, its first stage, for a second visit.
 */
function factory(name: string, setup: JsonObject[]): EffectiveFactory {
  return makeFactory({
    name,
    root: `${ctx.home}/checkouts/${name}`,
    workers: { foreman: { role: "foreman" }, implementer: {} },
    blueprint: {
      worker: "foreman",
      start: "implement",
      stages: {
        implement: {
          worker: "implementer",
          prompt: "Make the change.",
          to: "ship",
        },
        ship: {
          worker: "foreman",
          prompt: "Report what changed.",
          outputs: "A note.",
          gates: {
            ship: {
              prompt: "Answer 'ship' or 'rework'.",
              outputs: "'ship' or 'rework'.",
              x: { answers: ["ship", "rework"] },
            },
          },
          to: [
            {
              to: "implement",
              when: "The ship gate was answered 'rework'.",
              x: { when: { gate: "ship", equals: "rework" } },
            },
            { to: "end", when: "Otherwise." },
          ],
        },
      },
    },
    blueprintX: { setup, finally: [FINALLY] },
  });
}

/** The scripted agent: each stage is done in one turn. */
function agent(store: Store): FakeAgent {
  return new FakeAgent(
    scriptTable([
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done({ summary: "Changed it." }),
      },
      { kind: "stage", stage: "ship", reply: reply.done({ note: "Ready." }) },
    ]),
    { sessions: store.sessions },
  );
}

function executor(effective: EffectiveFactory, store: Store): Executor {
  return new Executor({ factory: effective, store, driver: agent(store) });
}

/** A clock that moves a fixed 1.5 seconds on every read, so durations are fixed. */
function steppingClock(): () => number {
  let t = Date.UTC(2026, 0, 1);
  return () => (t += 1500);
}

function order(store: Store, taskId: string): string[] {
  const file = join(taskWorkspacePath(store.paths, taskId), "order");
  try {
    return readFileSync(file, "utf8").trim().split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

function setupRan(events: readonly OfsEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "setup.ran" ? [`${e.payload.step}:${e.payload.result}`] : [],
  );
}

/** Answers the open gate of a task waiting at it. */
function answer(store: Store, taskId: string, choice: string): void {
  const gate = store.listGates({ taskId, status: "open" })[0];
  if (gate === undefined) throw new Error("no open gate");
  answerGate(store, gate.id, { choice, channel: "cli" }, "person");
}

describe("the steps of x-ofs.setup", () => {
  it("run in order in the worktree, after the workspace and before the first turn (AC1)", async () => {
    const effective = factory("setup-order", [step("install"), step("build")]);
    const store = Store.open(effective, { now: steppingClock() });
    const run = executor(effective, store);
    const task = run.createTask("Do it.");
    expect((await run.run(task.id)).status).toBe("waiting_gate");

    // Both ran in the task's workspace, in order.
    expect(order(store, task.id)).toEqual(["install", "build"]);
    const events = store.events(task.id);
    expect(setupRan(events)).toEqual(["install:success", "build:success"]);
    // After the workspace was prepared, before the first stage and its turn.
    const types = events.map((e) => e.type);
    const first = types.indexOf("setup.ran");
    const last = types.lastIndexOf("setup.ran");
    expect(types.indexOf("workspace.prepared")).toBeLessThan(first);
    expect(last).toBeLessThan(types.indexOf("stage.started"));
    expect(last).toBeLessThan(types.indexOf("turn.started"));
    // Each record holds the name, the result and the duration.
    for (const e of events) {
      if (e.type !== "setup.ran") continue;
      expect(e.payload.exitCode).toBe(0);
      expect(e.payload.durationMs).toBeGreaterThan(0);
    }
    store.close();
  });

  it("run once: not after a gate, a restart or a later visit of the first stage (AC2)", async () => {
    const effective = factory("setup-once", [step("install"), step("build")]);
    let store = Store.open(effective);
    const task = executor(effective, store).createTask("Do it.");
    expect((await executor(effective, store).run(task.id)).status).toBe(
      "waiting_gate",
    );
    // The gate is answered `rework`: the task goes back to its first stage for a second visit.
    answer(store, task.id, "rework");
    // The runtime restarts: a new store and a new executor on the same files.
    store.close();
    store = Store.open(effective);
    expect((await executor(effective, store).run(task.id)).status).toBe(
      "waiting_gate",
    );
    answer(store, task.id, "ship");
    expect((await executor(effective, store).run(task.id)).status).toBe(
      "completed",
    );

    const events = store.events(task.id);
    const visits = events.filter(
      (e) => e.type === "stage.started" && e.stage === "implement",
    );
    expect(visits).toHaveLength(2);
    expect(setupRan(events)).toEqual(["install:success", "build:success"]);
    expect(order(store, task.id)).toEqual([
      "install",
      "build",
      "finally:completed",
    ]);
    store.close();
  });

  it("stop at a step that fails: no later step, no stage, the task failed and finally run (AC3)", async () => {
    const effective = factory("setup-fails", [
      step("install"),
      {
        name: "build",
        shell: "sh",
        command: "echo compiling; echo 'missing module left-pad' >&2; exit 3",
      },
      step("never"),
    ]);
    const store = Store.open(effective);
    const run = executor(effective, store);
    const task = run.createTask("Do it.");
    const outcome = await run.run(task.id);

    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toContain('"build"');
    expect(outcome.failureReason).toContain("exit code 3");
    expect(outcome.failureReason).toContain("missing module left-pad");
    const events = store.events(task.id);
    expect(setupRan(events)).toEqual(["install:success", "build:fail"]);
    expect(events.some((e) => e.type === "stage.started")).toBe(false);
    expect(events.some((e) => e.type === "turn.started")).toBe(false);
    expect(order(store, task.id)).toEqual(["install", "finally:failed"]);
    expect(verifyTaskState(store, task.id).differences).toEqual([]);
    store.close();
  });
});

describe("a setup that does not pass, and what the log shows", () => {
  it("stop a step at its time limit and fail the task, saying it timed out (AC4)", async () => {
    const effective = factory("setup-timeout", [
      { name: "install", shell: "sh", command: "sleep 30", timeoutSeconds: 1 },
      step("never"),
    ]);
    const store = Store.open(effective);
    const run = executor(effective, store);
    const task = run.createTask("Do it.");
    const outcome = await run.run(task.id);

    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toContain('"install"');
    expect(outcome.failureReason).toContain("timed out");
    const events = store.events(task.id);
    expect(setupRan(events)).toEqual(["install:timeout"]);
    expect(events.some((e) => e.type === "stage.started")).toBe(false);
    expect(order(store, task.id)).toEqual(["finally:failed"]);
    store.close();
  }, 15_000);

  it("run again from the first step after `ofs retry`, and the first stage starts when they pass (AC5)", async () => {
    const effective = factory("setup-retry", [
      step("install"),
      {
        name: "build",
        shell: "sh",
        command: "test -f fixed && printf 'build\\n' >> order",
      },
    ]);
    const store = Store.open(effective);
    const run = executor(effective, store);
    const task = run.createTask("Do it.");
    expect((await run.run(task.id)).status).toBe("failed");

    writeFileSync(join(taskWorkspacePath(store.paths, task.id), "fixed"), "");
    retryTask(store, task.id, { by: "person", channel: "cli" });
    expect((await run.run(task.id)).status).toBe("waiting_gate");

    const events = store.events(task.id);
    expect(setupRan(events)).toEqual([
      "install:success",
      "build:fail",
      "install:success",
      "build:success",
    ]);
    expect(order(store, task.id)).toEqual([
      "install",
      "finally:failed",
      "install",
      "build",
    ]);
    const types = events.map((e) => e.type);
    expect(types.lastIndexOf("setup.ran")).toBeLessThan(
      types.indexOf("stage.started"),
    );
    store.close();
  });

  it("are absent from a factory that declares none: no new event (AC6)", async () => {
    const effective = factory("setup-none", []);
    const store = Store.open(effective);
    const run = executor(effective, store);
    const task = run.createTask("Do it.");
    expect((await run.run(task.id)).status).toBe("waiting_gate");
    expect(store.events(task.id).some((e) => e.type === "setup.ran")).toBe(
      false,
    );
    store.close();
  });

  it("show in `ofs log` with their name, whether they passed and how long they took (AC8)", async () => {
    const effective = factory("setup-log", [
      step("install"),
      { name: "build", shell: "sh", command: "exit 2" },
    ]);
    const store = Store.open(effective, { now: steppingClock() });
    const run = executor(effective, store);
    const task = run.createTask("Do it.");
    expect((await run.run(task.id)).status).toBe("failed");

    const events = store.events(task.id);
    const durations = events.flatMap((e) =>
      e.type === "setup.ran" ? [e.payload.durationMs] : [],
    );
    expect(durations).toHaveLength(2);
    const text = renderLogText(events);
    const lines = text.split("\n").filter((l) => / setup \w+: /.test(l));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(
      `setup install: passed in ${((durations[0] ?? 0) / 1000).toFixed(1)}s`,
    );
    expect(lines[1]).toContain(
      `setup build: failed (exit 2) in ${((durations[1] ?? 0) / 1000).toFixed(1)}s`,
    );
    store.close();
  });
});

/** What the test reads of the example in docs/execution.md. */
const Example = z.object({
  repositories: z.array(z.object({ owner: z.string(), name: z.string() })),
  blueprint: z.object({
    "x-ofs": z.object({ setup: z.array(z.record(z.string(), z.json())) }),
  }),
});

/** A repository with a lock file, and a folder with an `npm` that needs one and no network. */
function repositoryAndNpm() {
  const repo = join(ctx.home, "a-checkout");
  mkdirSync(repo);
  writeFileSync(join(repo, "package-lock.json"), "{}\n");
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
      { cwd: repo, stdio: "pipe" },
    );
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("-c", "commit.gpgsign=false", "commit", "-q", "-m", "initial");
  const bin = join(ctx.home, "bin");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "npm"),
    '#!/bin/sh\ntest -f package-lock.json && echo "$*" > npm-ran\n',
    { mode: 0o755 },
  );
  return { repo, bin };
}

describe("the example of a setup step in docs/execution.md", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("runs in the factory's one repository, used as written", async () => {
    const doc = readFileSync(
      new URL("../../docs/execution.md", import.meta.url),
      "utf8",
    );
    const section = doc.split("### Steps that run once before the first")[1];
    const yaml = /```yaml\r?\n(.*?)```/s.exec(section ?? "")?.[1] ?? "";
    const { repositories, blueprint } = Example.parse(parse(yaml));
    expect(repositories).toHaveLength(1);

    const { repo, bin } = repositoryAndNpm();
    vi.stubEnv("PATH", [bin, process.env["PATH"]].join(delimiter));
    const effective = factory("setup-example", blueprint["x-ofs"].setup);
    effective.repositories = repositories;
    const store = Store.open(effective);
    const run = new Executor({
      factory: effective,
      store,
      driver: agent(store),
      workspaces: new GitWorktreeWorkspaces({ checkoutFor: () => repo }),
    });
    const task = run.createTask("Do it.");
    await run.run(task.id);

    expect(setupRan(store.events(task.id))).toEqual(["install:success"]);
    const ran = join(
      taskWorkspacePath(store.paths, task.id),
      repositories[0]?.name ?? "",
      "npm-ran",
    );
    expect(readFileSync(ran, "utf8")).toBe("ci --no-audit --no-fund\n");
  });
});

/** The diagnostics of a blueprint that declares `setup`. */
function at(setup: JsonObject[]) {
  return checkFinally({ "x-ofs": { setup } }, "factory.yaml", "/blueprint");
}

describe("validation of x-ofs.setup (AC7)", () => {
  it("names the step whose key a finally step would refuse", () => {
    const found = at([
      { name: "install", shell: "sh", command: "npm ci", retry: 2 },
    ]);
    expect(found.map((d) => d.code)).toEqual(["x-ofs/setup-unknown-key"]);
    expect(found[0]?.message).toContain('x-ofs.setup step "install"');
  });

  it("names the step without a command", () => {
    const found = at([{ name: "install", shell: "sh" }]);
    expect(found.map((d) => d.code)).toEqual(["x-ofs/setup-missing-field"]);
    expect(found[0]?.message).toContain('x-ofs.setup step "install"');
    expect(found[0]?.message).toContain("command");
  });
});
