/** Which tasks a commit's message names (`found-work-git.ts`, docs/cli.md, D-found-work-6). */
import { describe, expect, it } from "vitest";
import { namedTasks } from "../../src/runtime/found-work-git.js";

const named = (message: string) => [...namedTasks(message)];

describe("the tasks a commit's message names", () => {
  it.each([
    ["Fix it (#12)\n\nWhy.\n\nTask: t-abc123\n", ["t-abc123"]],
    ["Fix it\r\n\r\nTask: t-abc123\r\nCo-Authored-By: a <a@b>", ["t-abc123"]],
    // The trailer counts beside other ids, and each of several trailers does.
    ["Fix it (task t-zzz999)\n\nTask: t-abc123", ["t-abc123"]],
    ["Both\n\nTask: t-abc123\nTask: t-def456", ["t-abc123", "t-def456"]],
  ])("by a `Task:` line: %j", (message, ids) => {
    expect(named(message)).toEqual(ids);
  });

  it.each([
    "ofs: implement (task t-abc123)",
    "Faster (key X-fast; dogfood task t-abc123) (#9)",
    "Fewer launches\n\nThe work of factory\ntask X-fewer-git (t-abc123), taken from its branch.",
    "factory task X-name (t-abc123)",
    "Change\n\nWritten by the ofs runtime for task t-abc123: the summary",
  ])("by one id in a form that says so: %j", (message) => {
    expect(named(message)).toEqual(["t-abc123"]);
  });

  it.each([
    "Later work\n\nfollows t-abc123",
    "Later work, follows task t-abc123",
    "Later work\n\nIt follows\ntask t-abc123.",
    "Later work, follows X-name (t-abc123)",
    "ofs: implement (task t-abc123), after t-def456",
    "Two (task t-abc123) (task t-def456)",
    'Revert "ofs: implement (task t-abc123)"\n\nThis reverts commit 1234.',
    "Fix\n\ntask: t-abc123",
    "Fix\n\n> Task: t-abc123",
    "Nothing named",
  ])("not by %j", (message) => {
    expect(named(message)).toEqual([]);
  });
});
