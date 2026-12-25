/**
 * `start_task` with `documents`: the same documents `ofs run --attach` takes, under the same
 * rules, attached to the task it creates and listed by `get_task`'s own reader (`ofs show`).
 */
import { describe, expect, it } from "vitest";
import { storedDocuments } from "../../src/documents/log.js";
import { Store } from "../../src/exec/store.js";
import { useTemp } from "../runtime/helpers.js";
import { connect, StartResult, twoFactories } from "./helpers.js";

const temp = useTemp();

const SPEC =
  "<!doctype html>\n<title>The spec</title>\n<h1>Gift message</h1>\n";

/** The documents of a task of the web factory, read from its store. */
function documentsOf(home: string, root: string, taskId: string) {
  const store = Store.open(
    { name: "web-factory", root },
    { env: { OFS_HOME: home } },
  );
  try {
    return storedDocuments(store, taskId);
  } finally {
    store.close();
  }
}

describe("ofs MCP server: start_task documents", () => {
  it("attaches each document, an empty one included, as a person's", async () => {
    const f = await twoFactories(temp);
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const started = StartResult.parse(
        (
          await mcp.call("start_task", {
            name: "Fix the bug",
            request: "Build the gift message field",
            cwd: f.webRepo,
            documents: [
              { name: "spec.html", content: SPEC },
              // An empty file is a valid document: `ofs run --attach` takes one, so this must too.
              { name: "notes.md", content: "" },
            ],
          })
        ).json,
      );
      const documents = documentsOf(f.home, f.webDir, started.task.taskId);
      expect(
        documents.map((d) => [d.name, d.title, d.kind, d.size, d.version]),
      ).toEqual([
        ["spec.html", "The spec", "html", Buffer.byteLength(SPEC, "utf8"), 1],
        ["notes.md", "notes.md", "markdown", 0, 1],
      ]);
      expect(documents.every((d) => d.by.kind === "person")).toBe(true);
    } finally {
      await mcp.close();
    }
  });

  it("refuses a batch that breaks a rule, naming the document and the rule", async () => {
    const f = await twoFactories(temp);
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const kind = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Build it",
        cwd: f.webRepo,
        documents: [{ name: "design.pdf", content: "%PDF" }],
      });
      expect(kind.isError).toBe(true);
      expect(kind.text).toContain("documents: design.pdf:");
      expect(kind.text).toContain(".html, .htm, .md, .txt");
      const twice = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "Build it",
        cwd: f.webRepo,
        documents: [
          { name: "notes.md", content: "# One" },
          { name: "notes.md", content: "# Two" },
        ],
      });
      expect(twice.isError).toBe(true);
      expect(twice.text).toContain('"notes.md" is given twice');
      // Neither call created a task.
      expect(
        (await mcp.call("list_tasks", { factory: "web-factory" })).text,
      ).toContain('{"tasks":[]}');
    } finally {
      await mcp.close();
    }
  });
});
