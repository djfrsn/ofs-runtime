// @module-tag protection
/** What a running command wrote last, as a reader of the running turn may see it (docs/harness.md). */
import type { SessionUpdate, ToolCallUpdate } from "@agentclientprotocol/sdk";
import { expect, it } from "vitest";
import { conversationOf } from "../../src/harness/conversation.js";
import { LiveTail } from "../../src/harness/live-tail.js";
import { TurnCollector } from "../../src/harness/turn.js";
import type { NewestOfTurn } from "../../src/model/conversation.js";
import { call, CWD, MemorySink, plan, thought } from "./conversation-kit.js";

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
  const told: { newest: NewestOfTurn | undefined; calls: string }[] = [];
  const collector = new TurnCollector(
    "t-1:implementer",
    undefined,
    () => 0,
    (calls, newest) =>
      told.push({ newest: newest?.(), calls: JSON.stringify(calls) }),
    conversationOf(new MemorySink(), CWD, undefined, { env }),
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
  const text = told.at(-1)?.newest?.output.get(1);
  expect(text).toMatch(/\n12 of 40$/);
  expect(text).not.toContain("hunter2");
  report({
    status: "completed",
    _meta: { terminal_exit: { exit_code: 0, terminal_id: "x" } },
  });
  expect(told.at(-1)?.newest?.output.size).toBe(0);
  // The record of the turn keeps the call without it: what came back is kept once, in its file.
  expect(told.map((t) => t.calls).join("")).not.toContain("12 of 40");
  expect(JSON.stringify(collector.result().toolCalls)).not.toContain("12 of");
});

it("says nothing of a command that reads a secret file", () => {
  const { told, wrote } = running("cat .env");
  wrote("PLAIN=words\n");
  expect(told.at(-1)?.newest?.output.size).toBe(0);
});

/** The collector of a turn in which the agent thinks, a second on with each update. */
function thinking(env: Record<string, string> = {}, how?: "summary") {
  let now = Date.parse("2026-12-01T10:00:00Z");
  const told: NewestOfTurn[] = [];
  const collector = new TurnCollector(
    "t-1:implementer",
    undefined,
    () => now,
    (_, newest) => {
      if (newest !== undefined) told.push(newest());
    },
    conversationOf(new MemorySink(), CWD, env, {
      env: {},
      ...(how !== undefined && { thinking: how }),
    }),
  );
  const hear = (...updates: SessionUpdate[]) => {
    for (const update of updates) {
      now += 1000;
      collector.onUpdate(update);
    }
    return told.at(-1)?.thoughts;
  };
  return { told, hear, collector };
}
const says = (text: string): SessionUpdate => ({
  sessionUpdate: "agent_message_chunk",
  content: { type: "text", text },
});
const second = (n: number) => `2026-12-01T10:00:0${n}.000Z`;

it("tells what the agent thinks as it comes, without the word that is being written", () => {
  const { hear } = thinking();
  expect(hear(thought(""))).toEqual([{ after: 0, at: second(1), text: "" }]);
  expect(hear(thought("First the gree"))).toMatchObject([
    { at: second(1), text: "First the" },
  ]);
  expect(hear(thought("ting."), ...call("one", { kind: "read" }))).toEqual([
    {
      after: 0,
      at: second(1),
      endedAt: second(4),
      text: "First the greeting.",
    },
    // It thought before, and nothing came from it since its call ended.
    { after: 1, at: second(5), text: "" },
  ]);
  // The time it was silent is of the thought that follows.
  expect(hear(thought("Then the "))?.at(-1)).toEqual({
    after: 1,
    at: second(5),
    text: "Then the",
  });
  const last = hear(says("Done."));
  expect(last?.at(-1)).toMatchObject({ endedAt: second(7) });
});

it("does not take an agent for thinking that never thought, or that writes or works", () => {
  const { hear } = thinking();
  expect(hear(...call("one", { kind: "read" }))).toEqual([]);
  const other = thinking();
  other.hear(thought("Hm "), ...call("one", { kind: "read" }));
  expect(other.hear(says("I will."))).toHaveLength(1);
  const [begun] = call("two", { kind: "read" });
  expect(begun && other.hear(begun)).toHaveLength(1);
});

it("takes an agent that sends its thinking for thinking from the start of the turn", () => {
  const { told, hear } = thinking({}, "summary");
  expect(told.at(-1)?.thoughts).toEqual([
    { after: 0, at: second(0), text: "", summary: true },
  ]);
  // Of one that is not known to, nothing is said before its first thought.
  expect(thinking().told).toEqual([]);
  // What it does first ends that, and it thinks again once that is over.
  const [begun, ended] = call("one", { kind: "read" });
  expect(begun && hear(begun)).toEqual([]);
  expect(ended && hear(ended)).toMatchObject([{ after: 1, text: "" }]);
});

it("keeps secrets and a private key that is being written out of a running thought", () => {
  const { hear } = thinking({ API_TOKEN: "hunter2-hunter2" });
  const text = (piece: string) => hear(thought(piece))?.at(-1)?.text;
  expect(text("it is hunter2-hun")).toBe("it is");
  expect(text("ter2 and ")).not.toContain("hunter2");
  expect(text("-----BEGIN PRIVATE KEY-----\nabc def ")).not.toContain("abc");
});

it("holds only the newest of many thoughts, and says which are a summary", () => {
  const { hear, collector } = thinking({}, "summary");
  for (let n = 0; n < 5; n += 1)
    hear(thought(`${n} ${"x".repeat(20_000)}`), plan([`${n}`, "pending"]));
  const held = hear(thought("now "));
  expect(held?.[0]?.text.slice(0, 2)).toBe("2 ");
  expect(held?.every(({ summary }) => summary === true)).toBe(true);
  // The record of the turn has them all.
  const kept = collector
    .result()
    .conversation?.filter(({ type }) => type === "thinking");
  expect(kept).toHaveLength(6);
  expect(kept?.[0]).toMatchObject({ summary: true, endedAt: second(2) });
});
