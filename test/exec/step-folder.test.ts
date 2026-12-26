/**
 * The folder a step of `x-ofs.setup` or `x-ofs.finally` starts in: the one the task's checks run in
 * (docs/execution.md, "Where a step starts").
 *
 * Deterministic: real git worktrees of scratch repositories, a scripted agent, and steps and a
 * check that print the folder they run in, read back from the log.
 */
import { realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { TextRef } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { stepFolder } from "../../src/exec/finally-steps.js";
import { taskWorkspacePath } from "../../src/exec/home.js";
import { cancelTask, retryTask } from "../../src/exec/interventions.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject } from "../../src/model/types.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import { copyRepo } from "../helpers/repo-template.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

const PRINT = `node -e "console.log(process.cwd())"`;

/** A step that prints its folder, then does `more`. */
const step = (name: string, extra: JsonObject = {}, more = "exit 0") => ({
  name,
  shell: "sh",
  command: `${PRINT}; ${more}`,
  ...extra,
});

interface Setup {
  repos: string[];
  setup?: JsonObject[];
  finally?: JsonObject[];
  /** False: the repositories have no checkout, so no workspace can be prepared. */
  mapped?: () => boolean;
}

/** A factory with these repositories and steps, whose one stage has a check, and a task of it. */
function start(given: Setup) {
  const effective = makeFactory({
    name: "folders",
    root: `${ctx.home}/factory`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "work",
      stages: {
        work: {
          worker: "foreman",
          prompt: "Do the work.",
          x: { checks: [{ name: "where", run: PRINT }] },
          to: "end",
        },
      },
    },
    blueprintX: { setup: given.setup ?? [], finally: given.finally ?? [] },
  });
  effective.repositories = given.repos.map((name) => ({
    owner: "example-org",
    name,
  }));
  for (const name of given.repos)
    copyRepo(join(ctx.home, "checkouts", name), {
      "README.md": `# ${name}\n`,
      "docs/index.md": "# docs\n",
    });
  const store = Store.open(effective);
  const executor = new Executor({
    factory: effective,
    store,
    driver: new FakeAgent(
      scriptTable([
        { kind: "stage", stage: "work", reply: reply.done({ summary: "ok" }) },
      ]),
      { sessions: store.sessions },
    ),
    workspaces: new GitWorktreeWorkspaces({
      checkoutFor: ({ name }) =>
        given.mapped?.() === false
          ? undefined
          : join(ctx.home, "checkouts", name),
    }),
  });
  const { id } = executor.createTask("Do it.");
  return { store, executor, id };
}

/** `<name> <folder>` of each step and check that ran, the folder relative to the workspace's. */
function folders(store: Store, taskId: string): string[] {
  const workspace = realpathSync.native(taskWorkspacePath(store.paths, taskId));
  const line = (name: string, output: TextRef) => {
    // The last line: Git Bash on Windows may print a warning of its own before the command runs.
    const printed = store.readText(output).trim().split(/\r?\n/).at(-1) ?? "";
    const folder = relative(workspace, realpathSync.native(printed));
    return `${name} ${folder.replaceAll("\\", "/") || "."}`;
  };
  return store
    .events(taskId)
    .flatMap((e) =>
      e.type === "setup.ran" || e.type === "finally.ended"
        ? [line(e.payload.step, e.payload.output)]
        : e.type === "check.ran"
          ? [line("check", e.payload.output)]
          : [],
    );
}

/** Where a step with this `cwd` starts, in the workspace of the one repository `app`. */
const at = (cwd?: string) =>
  relative("/w", stepFolder("/w", "app", cwd)).replaceAll("\\", "/");

/** Makes the task's log one of a version that did not record where the steps start. */
function asOlderVersion(store: Store): void {
  const db = new DatabaseSync(store.paths.stateDb);
  db.exec("DROP TRIGGER events_no_update");
  const changed = db
    .prepare(
      "UPDATE events SET body = json_remove(body, '$.payload.stepsIn') WHERE type = 'workspace.prepared' AND body LIKE '%stepsIn%'",
    )
    .run();
  db.close();
  expect(changed.changes).toBe(1);
}

describe("a step without a folder starts where the task's checks run", () => {
  it("in the folder of the one repository (AC1, AC2)", async () => {
    const { store, executor, id } = start({
      repos: ["web-app"],
      setup: [step("install"), step("docs", { cwd: "docs" })],
      finally: [step("cleanup"), step("above", { cwd: ".." })],
    });
    expect((await executor.run(id)).status).toBe("completed");
    expect(folders(store, id)).toEqual([
      "install web-app",
      "docs web-app/docs",
      "check web-app",
      "cleanup web-app",
      "above .",
    ]);
  });

  it("in the workspace folder with two repositories (AC5)", async () => {
    const { store, executor, id } = start({
      repos: ["web-app", "api"],
      setup: [step("install"), step("api", { cwd: "api" })],
      finally: [step("cleanup")],
    });
    expect((await executor.run(id)).status).toBe("completed");
    expect(folders(store, id)).toEqual([
      "install .",
      "api api",
      "check .",
      "cleanup .",
    ]);
  });
});

describe("what keeps working", () => {
  it("a cwd that names the repository's folder, or one below it (AC3)", async () => {
    const { store, executor, id } = start({
      repos: ["web-app"],
      setup: [step("named", { cwd: "web-app" })],
      finally: [
        step("dotted", { cwd: "./web-app/" }),
        step("below", { cwd: "web-app/docs" }),
      ],
    });
    expect((await executor.run(id)).status).toBe("completed");
    expect(folders(store, id)).toEqual([
      "named web-app",
      "check web-app",
      "dotted web-app",
      "below web-app/docs",
    ]);
  });

  it("the same cwd in a repository with a folder of its own name (AC3)", () => {
    expect(at("app")).toBe("app");
    expect(at("app/app")).toBe("app/app");
    expect(at("app-docs")).toBe("app/app-docs");
    expect(at()).toBe("app");
  });

  it("a task the runtime was updated under: its steps start where they started", async () => {
    const { store, executor, id } = start({
      repos: ["web-app"],
      setup: [
        step("named", { cwd: "web-app" }),
        // Fails until the file is there, so the task owes its setup when the runtime is updated.
        step("install", {}, "test -f fixed || test -f ../fixed"),
      ],
      finally: [step("cleanup")],
    });
    expect((await executor.run(id)).status).toBe("failed");
    const before = folders(store, id).length;
    asOlderVersion(store);
    writeFileSync(join(taskWorkspacePath(store.paths, id), "fixed"), "");
    retryTask(store, id, { by: "person", channel: "cli" });
    expect((await executor.run(id)).status).toBe("completed");
    expect(folders(store, id).slice(before)).toEqual([
      "named web-app",
      "install .",
      "check web-app",
      "cleanup .",
    ]);
  });
});

describe("the finally steps of a task whose workspace is not there (AC4)", () => {
  it("run in the workspace folder when it could not be prepared", async () => {
    const { store, executor, id } = start({
      repos: ["web-app"],
      finally: [step("cleanup")],
      mapped: () => false,
    });
    await expect(executor.run(id)).rejects.toThrow("has no checkout");
    cancelTask(store, id, { by: "person", channel: "cli" });
    await executor.run(id);
    expect(folders(store, id)).toEqual(["cleanup ."]);
  });

  it("run in the workspace folder when a later run could not prepare it again", async () => {
    let mapped = true;
    const { store, executor, id } = start({
      repos: ["web-app"],
      setup: [step("install", {}, "exit 1")],
      finally: [step("cleanup")],
      mapped: () => mapped,
    });
    expect((await executor.run(id)).status).toBe("failed");
    expect(folders(store, id).at(-1)).toBe("cleanup web-app");
    rmSync(join(taskWorkspacePath(store.paths, id), "web-app"), {
      recursive: true,
    });
    mapped = false;
    retryTask(store, id, { by: "person", channel: "cli" });
    await expect(executor.run(id)).rejects.toThrow("has no checkout");
    cancelTask(store, id, { by: "person", channel: "cli" });
    await executor.run(id);
    const [last] = store
      .events(id)
      .filter((e) => e.type === "finally.ended")
      .slice(-1);
    expect(last?.type === "finally.ended" && last.payload.result).toBe(
      "success",
    );
  });
});
