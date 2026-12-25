/**
 * `start_task`, `rename_task` and the name of a task (docs/mcp.md): kept on the task and listed,
 * changed later, refused by the rule `ofs run --name` uses. The CLI path is in `test/runtime/task-name.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { useTemp } from "../runtime/helpers.js";
import { logOf } from "../review/helpers.js";
import { connect, StartResult, twoFactories } from "./helpers.js";

const temp = useTemp();

describe("ofs MCP server: the name of a task", () => {
  it("keeps it on the task, and refuses one that is not one line", async () => {
    const f = await twoFactories(temp);
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const start = (name: string) =>
        mcp.call("start_task", {
          request: "fix the bug",
          factory: "web-factory",
          name,
        });
      const refused = await start("Fix\nlogin");
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain("name: a name is one line");
      expect((await start("Fix login")).json).toMatchObject({
        task: { name: "Fix login" },
      });
      expect((await mcp.call("list_tasks")).json).toMatchObject({
        tasks: [{ name: "Fix login" }],
      });
    } finally {
      await mcp.close();
    }
  });

  it("starts no task without a title of at most 70 characters, and says what one is", async () => {
    const f = await twoFactories(temp);
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const start = (title: { name?: string }) =>
        mcp.call("start_task", {
          request: "fix the bug",
          factory: "web-factory",
          ...title,
        });
      for (const title of [{}, { name: " " }, { name: "x".repeat(71) }]) {
        const refused = await start(title);
        expect(refused.isError).toBe(true);
        expect(refused.text).toContain(
          "a title of at most 70 characters that starts with a verb",
        );
      }
      expect((await mcp.call("list_tasks")).json).toMatchObject({ tasks: [] });
      const longest = "x".repeat(70);
      expect((await start({ name: longest })).json).toMatchObject({
        task: { name: longest },
      });
    } finally {
      await mcp.close();
    }
  });

  it("rename_task changes it by the same rule, and an empty name takes it away", async () => {
    const f = await twoFactories(temp);
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const started = StartResult.parse(
        (
          await mcp.call("start_task", {
            name: "Fix the bug",
            request: "fix the bug",
            factory: "web-factory",
          })
        ).json,
      );
      const task = started.task.taskId;
      const rename = (name: string) => mcp.call("rename_task", { task, name });
      const refused = await rename("Fix\nlogin");
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain("name: a name is one line");
      expect((await rename("Fix login")).json).toMatchObject({
        task: { taskId: task, name: "Fix login" },
        renamed: true,
      });
      expect((await rename("Fix login")).json).toMatchObject({
        renamed: false,
      });
      expect((await mcp.call("list_tasks")).json).toMatchObject({
        tasks: [{ name: "Fix login" }],
      });
      expect((await mcp.call("get_task", { task })).json).toMatchObject({
        name: "Fix login",
      });
      const bare = (await rename("")).json;
      expect(bare).toMatchObject({ task: { taskId: task }, renamed: true });
      expect(bare).not.toHaveProperty("task.name");
      const renames = (await logOf(f.home, task))
        .filter(({ type }) => type === "task.renamed")
        .map(({ payload }) => payload);
      const by = {
        by: "agent",
        channel: "mcp",
        actor: expect.objectContaining({ kind: "agent", via: "mcp" }),
      };
      expect(renames).toEqual([{ ...by, name: "Fix login" }, by]);
      expect(
        (await mcp.call("rename_task", { task: "t-none", name: "x" })).isError,
      ).toBe(true);
    } finally {
      await mcp.close();
    }
  });
});
