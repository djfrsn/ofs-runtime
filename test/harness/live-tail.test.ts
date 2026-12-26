// @module-tag protection
/** What a running command wrote last, as a reader of the running turn may see it (docs/harness.md). */
import type { ToolCallUpdate } from "@agentclientprotocol/sdk";
import { expect, it } from "vitest";
import { conversationOf } from "../../src/harness/conversation.js";
import { LiveTail } from "../../src/harness/live-tail.js";
import { TurnCollector } from "../../src/harness/turn.js";
import type { NewestOutput } from "../../src/model/conversation.js";
import { CWD, MemorySink } from "./conversation-kit.js";

const same = (text: string) => text;

function after(pieces: string[], hide = same): string | undefined {
  const tail = new LiveTail();
  for (const piece of pieces) tail.add(piece);
  return tail.newest(hide);
}

it("gives the last whole lines, and not the one that is being written", () => {
  expect(after(["one\ntwo\nthr"])).toBe("one\ntwo");
  expect(after(["one\ntwo\nthr", "ee\n"])).toBe("one\ntwo\nthree");
  expect(after(["no line yet"])).toBeUndefined();
  expect(after(["\n\n"])).toBeUndefined();
  const many = Array.from({ length: 30 }, (_, n) => `line ${n + 1}\n`);
  expect(after(many)?.split("\n")).toEqual(
    many.slice(-8).map((line) => line.trimEnd()),
  );
});

it("shows a line that was written over as it was last, and cuts a long one", () => {
  expect(after(["10%\r50%\r100%\r\ndone\n"])).toBe("100%\ndone");
  expect(after([`${"x".repeat(1000)}\n`])).toBe(`${"x".repeat(400)}…`);
});

it("never gives a line without its beginning, which may have been a secret's", () => {
  const tail = after([`SECRET=${"x".repeat(9000)}`, "yyy\nnext\n"]);
  expect(tail).toBe("next");
  expect(after([`SECRET=${"x".repeat(9000)}`, "x".repeat(9000)])).toBe(
    undefined,
  );
});

it("gives nothing once a private key began", () => {
  const key = ["ok\n-----BEG", "IN PRIVATE KEY-----\nabc\n"];
  expect(after(key)).toBeUndefined();
  expect(after([...key, "x\n".repeat(9000)])).toBeUndefined();
});

/** The collector of a turn with a command that runs, and what it told last. */
function running(command: string, env: Record<string, string> = {}) {
  const told: { newest: NewestOutput | undefined; calls: string }[] = [];
  const collector = new TurnCollector(
    "t-1:implementer",
    undefined,
    () => 0,
    (calls, newest) =>
      told.push({ newest: newest?.(), calls: JSON.stringify(calls) }),
    conversationOf(new MemorySink(), CWD, [env]),
  );
  const report = (more: Omit<Partial<ToolCallUpdate>, "toolCallId">) =>
    collector.onUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "exec-1",
      ...more,
    });
  report({
    kind: "execute",
    title: command,
    status: "in_progress",
    rawInput: { command },
  });
  const wrote = (data: string) =>
    report({ _meta: { terminal_output_delta: { data, terminal_id: "x" } } });
  return { told, report, wrote, collector };
}

it("is told with each piece while the command runs, without the turn's secrets, and not after it", () => {
  const { told, wrote, report, collector } = running("npm test", {
    API_TOKEN: "hunter2-hunter2",
  });
  wrote("using hunter2-hunter2\n");
  wrote("12 of 40\n");
  const text = told.at(-1)?.newest?.get(1);
  expect(text).toMatch(/\n12 of 40$/);
  expect(text).not.toContain("hunter2");
  report({
    status: "completed",
    _meta: { terminal_exit: { exit_code: 0, terminal_id: "x" } },
  });
  expect(told.at(-1)?.newest?.size).toBe(0);
  // The record of the turn keeps the call without it: what came back is kept once, in its file.
  expect(told.map((t) => t.calls).join("")).not.toContain("12 of 40");
  expect(JSON.stringify(collector.result().toolCalls)).not.toContain("12 of");
});

it("says nothing of a command that reads a secret file", () => {
  const { told, wrote } = running("cat .env");
  wrote("PLAIN=words\n");
  expect(told.at(-1)?.newest?.size).toBe(0);
});
