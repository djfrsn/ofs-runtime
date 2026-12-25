/**
 * `start_task` and acceptance criteria: a factory that requires them refuses a request without
 * any in the words `ofs run` uses, and a task started with them carries them as `AC1`, `AC2`, ...
 * (docs/mcp.md). The CLI path is in `test/runtime/criteria.test.ts`.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { registerFactory } from "../../src/registry/registry.js";
import { makeRepo, useTemp, writeFactory } from "../runtime/helpers.js";
import { connect, homeEnv, StartResult } from "./helpers.js";

const temp = useTemp();

const Detail = z.looseObject({
  taskId: z.string(),
  criteria: z.array(z.object({ id: z.string(), text: z.string() })).optional(),
});

async function requiring(): Promise<{ home: string; repo: string }> {
  const home = temp("home");
  const repo = makeRepo(
    join(temp("app"), "demo-app"),
    "git@github.com:example/demo-app.git",
  );
  const dir = writeFactory(temp("factory"), {
    name: "strict",
    repositories: [{ owner: "example", name: "demo-app" }],
    factoryExtra: "x-ofs:\n  request:\n    criteria: required\n",
  });
  await registerFactory(dir, {
    env: homeEnv(home),
    checkouts: { "example/demo-app": repo },
  });
  return { home, repo };
}

/** A numbered list of `count` criteria, a line each. */
const numbered = (count: number) =>
  Array.from({ length: count }, (_, i) => `${i + 1}. Step ${i + 1} holds.`);

describe("ofs MCP server: acceptance criteria", () => {
  it("refuses start_task without criteria in a factory that requires them, and creates no task", async () => {
    const { home, repo } = await requiring();
    const mcp = await connect({ home, spawnPid: process.pid });
    try {
      const refused = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Make the change",
        cwd: repo,
      });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain(
        "strict requires acceptance criteria with every request (x-ofs.request.criteria: required in its factory.yaml)",
      );
      expect(refused.text).toContain("`criteria` field of start_task");
      const blank = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Make the change",
        cwd: repo,
        criteria: ["   "],
      });
      expect(blank.isError).toBe(true);
      expect(blank.text).toContain("criteria: the list holds no criterion");
      const listed = await mcp.call("list_tasks", {});
      expect(listed.text).not.toContain("t-");
    } finally {
      await mcp.close();
    }
  });

  it("advises outcomes over instructions where the criteria are given", async () => {
    const mcp = await connect({ home: temp("home"), spawnPid: process.pid });
    try {
      const { tools } = await mcp.client.listTools();
      const start = tools.find(({ name }) => name === "start_task");
      expect(JSON.stringify(start?.inputSchema)).toContain(
        "Best written as outcomes someone can observe (given/when/then), not as instructions",
      );
    } finally {
      await mcp.close();
    }
  });

  it("starts a task with criteria in any wording and get_task carries them with their ids", async () => {
    const { home, repo } = await requiring();
    const mcp = await connect({ home, spawnPid: process.pid });
    try {
      const started = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Make the change",
        cwd: repo,
        criteria: [
          "Given the change, then change.txt exists.",
          "change.txt says ready.",
        ],
      });
      expect(started.isError, started.text).toBe(false);
      const { task } = StartResult.parse(started.json);
      const detail = await mcp.call("get_task", { task: task.taskId });
      expect(Detail.parse(detail.json).criteria).toEqual([
        { id: "AC1", text: "Given the change, then change.txt exists." },
        { id: "AC2", text: "change.txt says ready." },
      ]);
    } finally {
      await mcp.close();
    }
  });

  it("takes a list of ten in one entry apart, keeps paragraphs whole, and refuses one of too many", async () => {
    const { home, repo } = await requiring();
    const mcp = await connect({ home, spawnPid: process.pid });
    const start = (criteria: string[]) =>
      mcp.call("start_task", {
        name: "Fix the bug",
        request: "Make the change",
        cwd: repo,
        criteria,
      });
    const recorded = async (criteria: string[]) => {
      const started = await start(criteria);
      expect(started.isError, started.text).toBe(false);
      const { task } = StartResult.parse(started.json);
      const detail = await mcp.call("get_task", { task: task.taskId });
      return Detail.parse(detail.json).criteria;
    };
    try {
      expect(await recorded([numbered(10).join("\n")])).toEqual(
        numbered(10).map((_, i) => ({
          id: `AC${i + 1}`,
          text: `Step ${i + 1} holds.`,
        })),
      );
      const paragraphs =
        "Given a change.\n\nWhen it runs.\n\nThen it is ready.";
      expect(await recorded([paragraphs])).toEqual([
        { id: "AC1", text: paragraphs },
      ]);
      const refused = await start([numbered(51).join("\n")]);
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain(
        "criteria: the list holds 51 criteria, and a task carries at most 50",
      );
    } finally {
      await mcp.close();
    }
  });
});
