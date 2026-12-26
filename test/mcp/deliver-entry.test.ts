// @module-tag protection
/**
 * `start_task` cannot enter a task at a delivering stage, or at a stage from which one is
 * reached without passing a review stage or a gate (decision 296, docs/delivery.md). The refusal
 * is a usage error that names the stage.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { git, writeDeliverFactory } from "../helpers/delivery.js";
import { makeRepo, useTemp } from "../runtime/helpers.js";
import {
  connect,
  homeEnv,
  StartResult,
  TaskDetail,
  TaskLog,
  twoFactories,
} from "./helpers.js";

const temp = useTemp();

async function registered() {
  const home = temp("home");
  const dir = writeDeliverFactory(join(temp("factory"), "deliver-factory"), {
    name: "deliver-factory",
    // The remote is on a forge, which no test asks for a branch.
    noBase: true,
  });
  const repo = makeRepo(
    join(temp("repo"), "demo-app"),
    "git@github.com:example/demo-app.git",
  );
  await registerFactory(dir, {
    env: homeEnv(home),
    checkouts: { "example/demo-app": repo },
  });
  return { home, repo };
}

describe("ofs MCP server: the entry stage of a factory that delivers", () => {
  it("refuses start_task at the delivering stage, naming it", async () => {
    const { home, repo } = await registered();
    const mcp = await connect({ home, spawnPid: process.pid });
    try {
      const result = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Deliver it",
        cwd: repo,
        stage: "deliver",
      });
      expect(result.isError).toBe(true);
      expect(result.text).toContain("stage deliver");
      expect(result.text).toContain("x-ofs.deliver");
    } finally {
      await mcp.close();
    }
  });

  it("refuses a stage that reaches the delivery with no review and no gate", async () => {
    const { home, repo } = await registered();
    const mcp = await connect({ home, spawnPid: process.pid });
    try {
      const result = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Implement it",
        cwd: repo,
        stage: "implement",
      });
      expect(result.isError).toBe(true);
      expect(result.text).toContain("stage implement");
      expect(result.text).toContain("without passing a review stage or a gate");
    } finally {
      await mcp.close();
    }
  });

  it("refuses a ticket key the pattern does not allow, before the task exists", async () => {
    const { home, repo } = await registered();
    const mcp = await connect({ home, spawnPid: process.pid });
    try {
      const refused = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Add a greeting",
        cwd: repo,
        ticket: "OFS 13/../x",
      });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain("is not a ticket key");
      expect((await mcp.call("list_tasks", {})).text).not.toContain(
        "Add a greeting",
      );
      const taken = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Add a greeting",
        cwd: repo,
        ticket: "OFS-13",
      });
      expect(taken.isError).toBeFalsy();
      expect(StartResult.parse(taken.json).task.status).toBe("queued");
    } finally {
      await mcp.close();
    }
  });

  it("takes a branch as `ofs run --branch` does, and refuses it beside onto", async () => {
    const { home, repo } = await registered();
    // A checkout without a remote answers with its own branches.
    git(repo, "remote", "remove", "origin");
    git(repo, "branch", "epic");
    const mcp = await connect({ home, spawnPid: process.pid });
    const ask = { name: "Fix the bug", request: "Add a greeting", cwd: repo };
    try {
      const typo = await mcp.call("start_task", { ...ask, branch: "epik" });
      expect(typo.isError).toBe(true);
      expect(typo.text).toContain("close to it: epic");
      const both = await mcp.call("start_task", {
        ...ask,
        branch: "epic",
        onto: "t-none00",
      });
      expect(both.isError).toBe(true);
      expect(both.text).toContain("cannot be given together");
      const taken = await mcp.call("start_task", { ...ask, branch: "epic" });
      expect(taken.isError).toBeFalsy();
      const { taskId } = StartResult.parse(taken.json).task;
      expect((await mcp.call("get_task", { task: taskId })).json).toMatchObject(
        { targetBranch: "epic" },
      );
      const auto = await mcp.call("start_task", { ...ask, branch: "auto" });
      expect(auto.isError).toBeFalsy();
      const queued = StartResult.parse(auto.json).task.taskId;
      expect((await mcp.call("get_task", { task: queued })).json).toMatchObject(
        { branchChoice: { use: "pending" } },
      );
    } finally {
      await mcp.close();
    }
  });

  it("names a task by its ticket key, and answers with the task's own id", async () => {
    const { home, repo } = await registered();
    const mcp = await connect({ home, spawnPid: process.pid });
    try {
      const started = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Add a greeting",
        cwd: repo,
        ticket: "0.2.5-2",
      });
      const taskId = StartResult.parse(started.json).task.taskId;
      // The record carries the key, and both readers take the key in place of the id and answer
      // with the task it resolved to, never with the word that was passed (decision 403).
      const task = TaskDetail.parse(
        (await mcp.call("get_task", { task: "0.2.5-2" })).json,
      );
      expect(task.taskId).toBe(taskId);
      expect(task.ticket).toBe("0.2.5-2");
      const log = TaskLog.parse(
        (await mcp.call("get_task_log", { task: "0.2.5-2" })).json,
      );
      // The log result names the task as every other reader does: its id and its key.
      expect(log.taskId).toBe(taskId);
      expect(log.ticket).toBe("0.2.5-2");
    } finally {
      await mcp.close();
    }
  });

  it("still lets a task start at a stage of a factory that delivers nothing", async () => {
    const f = await twoFactories(temp);
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const result = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Report what happened",
        cwd: f.webRepo,
        stage: "report",
      });
      expect(result.isError).toBeFalsy();
      expect(StartResult.parse(result.json).task.status).toBe("queued");
    } finally {
      await mcp.close();
    }
  });
});

describe("ofs MCP server: another branch to land on", () => {
  it("takes landsIn as `ofs run --lands-in` does, and refuses it beside `auto`", async () => {
    const { home, repo } = await registered();
    git(repo, "remote", "remove", "origin");
    git(repo, "branch", "epic");
    const mcp = await connect({ home, spawnPid: process.pid });
    const ask = {
      name: "Fix the bug",
      request: "Add a greeting",
      cwd: repo,
      landsIn: "main",
    };
    try {
      const both = await mcp.call("start_task", { ...ask, branch: "auto" });
      expect(both.isError).toBe(true);
      const taken = await mcp.call("start_task", { ...ask, branch: "epic" });
      expect(taken.isError, taken.text).toBeFalsy();
      const { taskId } = StartResult.parse(taken.json).task;
      expect((await mcp.call("get_task", { task: taskId })).json).toMatchObject(
        { startBranch: "epic", targetBranch: "main" },
      );
    } finally {
      await mcp.close();
    }
  });
});
