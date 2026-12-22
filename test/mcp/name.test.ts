/**
 * `start_task` and the name of a task (docs/mcp.md): kept on the task and listed, refused by the
 * rule `ofs run --name` uses. The CLI path is in `test/runtime/task-name.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { useTemp } from "../runtime/helpers.js";
import { connect, twoFactories } from "./helpers.js";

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
});
