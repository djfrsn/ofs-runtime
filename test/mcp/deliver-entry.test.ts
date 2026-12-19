/**
 * `start_task` cannot enter a task at a delivering stage, or at a stage from which one is
 * reached without passing a review stage or a gate (roadmap E6, docs/delivery.md). The refusal
 * is a usage error that names the stage.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { writeDeliverFactory } from "../helpers/delivery.js";
import { makeRepo, useTemp } from "../runtime/helpers.js";
import { connect, homeEnv, StartResult, twoFactories } from "./helpers.js";

const temp = useTemp();

async function registered() {
  const home = temp("home");
  const dir = writeDeliverFactory(join(temp("factory"), "deliver-factory"), {
    name: "deliver-factory",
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

  it("still lets a task start at a stage of a factory that delivers nothing", async () => {
    const f = await twoFactories(temp);
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const result = await mcp.call("start_task", {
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
