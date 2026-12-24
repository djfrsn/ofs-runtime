/** A task's thread, read from made-up answers of the shape the route will have. */
import { expect, test } from "vitest";
import {
  blockedOf,
  cancelledOf,
  interruptOf,
  queuedOf,
  readThread,
  reopenOf,
  replyOf,
  saidOf,
} from "./thread-read.ts";
import { BLOCKED, ENDED, QUEUED, TAKEN_BACK } from "./seed-thread.ts";

const read = (answer: unknown) => {
  const thread = readThread(answer);
  if (thread === undefined) throw new Error("not a thread");
  return thread;
};

test("an answer is read part by part: what this version cannot read is left out, and an answer without a reply is none", () => {
  expect(readThread(undefined)).toBeUndefined();
  expect(readThread({ messages: [] })).toBeUndefined();
  const thread = read({
    reply: { worker: "w", stage: "s", state: "running", whileRunning: "later" },
    messages: [QUEUED.messages[0], { id: "m-2", state: "lost" }, "none"],
    blocked: { reason: 3 },
    reopen: "no",
  });
  expect(thread.reply.whileRunning).toBe("wait");
  expect(thread.messages.map(({ id }) => id)).toEqual(["m-1"]);
  expect(thread.blocked).toBeUndefined();
  expect(thread.reopen).toBeUndefined();
  // Every made-up answer is one the schema reads whole.
  for (const answer of [QUEUED, TAKEN_BACK, BLOCKED, ENDED])
    expect(read(answer)).toEqual(answer);
});

test("names between backticks are code, and a mark without its pair is text", () => {
  expect(saidOf("render in `markdown-app`.")).toEqual([
    { text: "render in " },
    { text: "markdown-app", code: true },
    { text: "." },
  ]);
  expect(saidOf("a ` alone")).toEqual([{ text: "a ` alone" }]);
  expect(saidOf("plain")).toEqual([{ text: "plain" }]);
});

test("a queued message says when it is delivered, and one taken back that it was never sent", () => {
  expect(queuedOf(read(QUEUED))).toEqual([
    {
      id: "m-1",
      text: QUEUED.messages[0]?.text,
      when: "delivers when turn 4 ends",
    },
  ]);
  expect(cancelledOf(read(QUEUED))).toEqual([]);
  expect(queuedOf(read(TAKEN_BACK))).toEqual([]);
  expect(cancelledOf(read(TAKEN_BACK)).map(({ text }) => text)).toEqual([
    "Queued message cancelled. It was never sent.",
  ]);
});

test("the box of a reply says where the worker stands, and offers to interrupt only while a turn runs and replies wait", () => {
  const running = replyOf(read(QUEUED));
  expect(running.to).toBe("lifecycle-worker");
  expect(running.context.map(({ text }) => text).join("")).toBe(
    "at implement · turn 4 running",
  );
  expect(running.interrupt).toBe(true);
  expect(running.tone).toBeUndefined();
  expect(
    replyOf(
      read({
        ...QUEUED,
        reply: { ...QUEUED.reply, whileRunning: "interrupt" },
      }),
    ).interrupt,
  ).toBe(false);
  const blocked = replyOf(read(BLOCKED));
  expect(blocked.tone).toBe("blocked");
  expect(blocked.interrupt).toBe(false);
  expect(blocked.chips).toEqual(BLOCKED.blocked?.suggestions);
  expect(blocked.context.map(({ text }) => text).join("")).toBe(
    "at implement · blocked",
  );
  expect(replyOf(read(ENDED)).hint).toBe(
    "A reply reopens the task at this stage.",
  );
  expect(interruptOf(read(QUEUED).reply)).toEqual({
    confirm: {
      title: "Interrupt turn 4?",
      words: "Cancels turn 4 and sends now. Doesn't use an attempt.",
    },
    note: "Turn 4 cancelled. Your message is the next prompt; attempt 1 of 3 is unchanged.",
  });
});

test("the card of a blocked worker has its reason with the code in it, what it assumed and what it changed", () => {
  const blocked = read(BLOCKED).blocked;
  if (blocked === undefined) throw new Error("not blocked");
  const card = blockedOf(blocked);
  expect(card.visit).toBe("visit 1");
  expect(
    card.reason.filter(({ code }) => code).map(({ text }) => text),
  ).toEqual(["markdown-core", "markdown-core", "markdown-app"]);
  expect(card.assumptions).toHaveLength(3);
  expect(
    card.changed.map((one) => one.map(({ text }) => text).join("")),
  ).toEqual([
    "3 files changed so far",
    "src/preview/HoverCard.tsx",
    "checks not run yet",
  ]);
  expect(
    blockedOf({
      ...blocked,
      filesChanged: 1,
      files: [],
      checks: "failed",
    }).changed.map((one) => one[0]?.text),
  ).toEqual(["1 file changed so far", "checks failed"]);
});

test("the card of a reopening names what runs again from the stage on, and what is kept, with no path of a machine", () => {
  const reopen = read(ENDED).reopen;
  if (reopen === undefined) throw new Error("cannot be reopened");
  const card = reopenOf(reopen);
  expect(card.runs.map(({ name, gate, words }) => [name, gate, words])).toEqual(
    [
      ["implement", undefined, "visit 2 · your message is the prompt"],
      ["security-check", undefined, "runs again on what changed"],
      ["review", undefined, "runs again on what changed"],
      ["ship", true, "human gate · asks you again"],
    ],
  );
  expect(card.kept.map(({ label, value }) => [label, value])).toEqual([
    ["Worktree", "workspaces/export-anchors"],
    ["Branch", "ofs/export-anchors"],
    ["PR", "#132 is updated, not replaced"],
    ["History", "Earlier turns stay in the conversation"],
  ]);
  expect(card.uses.map(({ text }) => text).join("")).toBe(
    "Uses a new visit: implement 2 of 4.",
  );
  expect(card.reopened.words).toBe(
    "visit 2 · lifecycle-worker is reading your message",
  );
  expect(JSON.stringify(card)).not.toMatch(/~\/|\/Users\/|\/home\//);
  expect(
    reopenOf({ ...reopen, kept: {} }).kept.map(({ label }) => label),
  ).toEqual(["History"]);
});
