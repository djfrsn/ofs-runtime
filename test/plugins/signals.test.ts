/**
 * A plugin's signals as records (docs/plugins.md, "Signals"): what is taken and what is refused,
 * by the check every answer goes through, and with real plugin processes and a real runner that
 * one is kept once for one id. What the report makes of them is in
 * `test/improve/plugin-signals.test.ts`.
 */
import { describe, expect, it } from "vitest";
import type { Json } from "../../src/model/types.js";
import { readRecords } from "../../src/plugins/extension-store.js";
import type { Permission } from "../../src/plugins/protocol.js";
import { checkJobAnswer } from "../../src/plugins/records.js";
import { taskIdFrom, useTemp } from "../runtime/helpers.js";
import { deliveries, EVERY, newHome, plugin } from "./deliver-helpers.js";
import { writePlugin } from "./helpers.js";

const temp = useTemp();
const ID = "example.signals";
const PERMISSIONS: Permission[] = ["tasks:delivery", "improve:contribute"];

const signal = (more: Record<string, Json> = {}) => ({
  record: "signal",
  id: "one",
  task: "t-1",
  time: "2026-03-03T10:00:00Z",
  kind: "qa",
  reason: "returned",
  text: "The basket is empty after signing in.",
  link: { kind: "outside", url: "https://example.test/qa/1" },
  ...more,
});
const { link: _link, ...BARE } = signal();

const answer = (records: Json[], permissions = PERMISSIONS) =>
  checkJobAnswer(
    { records, checkpoint: null },
    {
      plugin: { permissions },
      declared: { views: [] },
      // `t-1` is the one task of the factory.
      tasksAmong: (named) => new Set(named.filter((id) => id === "t-1")),
    },
  ).records;

describe("a signal in an answer", () => {
  it("is taken as it was given", () => {
    const inside = signal({ link: { kind: "inside", path: "/tasks" } });
    expect(answer([signal(), inside])).toEqual([signal(), inside]);
  });

  it.each<[string, Json, RegExp]>([
    [
      "a task of another factory",
      signal({ task: "t-elsewhere" }),
      /records\.1\.task: "t-elsewhere" is not a task of the factory/,
    ],
    ["no time", signal({ time: "yesterday" }), /records\.1\.time/],
    [
      "a kind that could name another plugin",
      signal({ kind: "example.other/qa" }),
      /records\.1\.kind: is not a name in lower case/,
    ],
    [
      "a sentence for a reason",
      signal({ reason: "It was returned" }),
      /records\.1\.reason: is not a name in lower case/,
    ],
    ["no text", signal({ text: "" }), /records\.1\.text/],
    ["a long text", signal({ text: "x".repeat(2001) }), /records\.1\.text/],
    ["no evidence", BARE, /records\.1\.link/],
    [
      "a link that is no address of the web",
      signal({ link: { kind: "outside", url: "javascript:alert(1)" } }),
      /records\.1\.link/,
    ],
    ["a stage of its own", signal({ stage: "review" }), /stage/],
  ])("AC2: refuses the whole answer with %s", (_, wrong, reason) => {
    expect(() => answer([signal(), wrong])).toThrow(reason);
  });

  it("AC2: needs its permission, and the refusal names it", () => {
    expect(() => answer([signal()], ["jobs:sync", "storage:own"])).toThrow(
      /its permissions do not cover: a signal needs improve:contribute/,
    );
  });
});

/** Answers each creation of a task with the signals that `more` changes, one for each. */
const answers = (...more: string[]) =>
  plugin(`return { records: events.filter((e) => e.type === "task.created").flatMap((e) =>
    [${more.map((fields) => `{ ...${JSON.stringify(signal())}, task: e.task.id, ${fields} }`).join(", ")}]) };`);

async function withSignals(code: string, permissions: string[] = PERMISSIONS) {
  const at = await newHome(temp);
  const fields = { permissions, events: EVERY };
  await at.ofs(["plugin", "link", writePlugin(temp("p"), ID, code, fields)]);
  await at.ofs(["plugin", "enable", ID, "--factory", "deliveries"]);
  return {
    at,
    kept: () => readRecords(at.factory.id, { record: "signal" }, at.env),
    /** Runs a task to its gate and delivers what happened; gives the task's id. */
    task: async () => {
      const said = await at.ofs(["run", "some work", "--detach"]);
      await at.ofs(["start", "--drain"]);
      return taskIdFrom(said);
    },
  };
}

describe("a signal a plugin process answers", () => {
  it("AC1: is kept with the plugin's id, and once for one id however often it is sent", async () => {
    const { at, kept, task } = await withSignals(
      answers('id: "same", text: "first"', 'id: "same", text: "second"'),
    );
    await task();
    expect(kept()).toMatchObject([{ plugin: ID, record: { text: "second" } }]);
    // Sent again in a later delivery, about the task of that one.
    const later = await task();
    expect(kept()).toMatchObject([{ record: { id: "same", task: later } }]);
    const listed = await at.ofs([
      "plugin",
      "records",
      "--factory",
      at.factory.id,
    ]);
    expect(listed).toBe(
      `2026-03-03T10:00:00Z  ${ID}  ${later}  signal qa  returned  second  https://example.test/qa/1\n`,
    );
    await at.ofs(["plugin", "uninstall", ID, "--purge"]);
    expect(kept()).toEqual([]);
  });

  it.each([
    [
      "one signal of two is not valid",
      answers('id: "good"', 'id: "bad", reason: "Not a word"'),
      PERMISSIONS,
      "records.1.reason: is not a name in lower case",
    ],
    [
      "the permission is missing",
      answers('id: "good"'),
      ["tasks:delivery", "storage:own"],
      "a signal needs improve:contribute",
    ],
  ])("AC2: is not kept when %s", async (_, code, permissions, why) => {
    const { at, kept, task } = await withSignals(code, permissions);
    await task();
    const state = (await deliveries(at))[ID];
    expect(state).toMatchObject({ delivered: 0, failures: 1 });
    expect(state?.lastError).toContain(why);
    expect(kept()).toEqual([]);
  });
});
