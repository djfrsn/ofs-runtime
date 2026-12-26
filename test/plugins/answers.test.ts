/**
 * What a plugin may answer to a delivery, and a subscription that grew after it was granted
 * (docs/plugins.md, "What a plugin may answer"), with real plugin processes and a real runner.
 */
import { describe, expect, it } from "vitest";
import { readRecords } from "../../src/plugins/extension-store.js";
import { cli, useTemp } from "../runtime/helpers.js";
import {
  deliveries,
  EVERY,
  FIELDS,
  newHome as homeIn,
  plugin,
  runTask,
  withPlugin,
} from "./deliver-helpers.js";
import { writePlugin } from "./helpers.js";

const temp = useTemp();
const newHome = () => homeIn(temp);

/** Answers a delivery with one observation about its first event; `fields` replace its own. */
const observation = (fields: string) =>
  `return { records: events.slice(0, 1).map((e) => ({ record: "observation", id: e.id, task: e.task.id, time: e.time, kind: "seen", status: "neutral", text: "seen", ${fields} })) };`;

describe("what a plugin answers", () => {
  const cases: [string, string, string[], string][] = [
    [
      "a record about a task that is not of the delivery",
      observation('task: "t-other"'),
      FIELDS.permissions,
      'records.0.task: "t-other" is not the task of an event of this delivery',
    ],
    [
      "a text over the limit",
      observation('text: "x".repeat(2001)'),
      FIELDS.permissions,
      "records.0.text: ",
    ],
    [
      "a link that is no address of the web",
      observation('link: { kind: "outside", url: "javascript:alert(1)" }'),
      FIELDS.permissions,
      "records.0.link",
    ],
    [
      "something that changes a task",
      "return { veto: true };",
      FIELDS.permissions,
      '"veto"',
    ],
    [
      "a record without the permission to store",
      observation(""),
      ["tasks:delivery"],
      "a record its permissions do not cover: an observation needs storage:own",
    ],
  ];

  it.each(cases)("is refused whole: %s", async (_, code, permissions, why) => {
    const at = await newHome();
    const folder = writePlugin(temp("p"), "example.bad", plugin(code), {
      ...FIELDS,
      permissions,
    });
    await at.ofs(["plugin", "link", folder]);
    await at.ofs([
      "plugin",
      "enable",
      "example.bad",
      "--factory",
      "deliveries",
    ]);
    await at.ofs(["run", "some work", "--detach"]);
    await at.ofs(["start", "--drain"]);
    const state = (await deliveries(at))["example.bad"];
    expect(state).toMatchObject({ delivered: 0, failures: 1 });
    expect(state?.lastError).toContain(why);
    expect(readRecords(at.factory.id, {}, at.env)).toEqual([]);
  });

  it("is kept with a link, and replaced by a record of the same id", async () => {
    const at = await newHome();
    const link = 'link: { kind: "inside", path: "/tasks" }';
    await withPlugin(
      at,
      "example.good",
      plugin(observation(`id: "one", ${link}`)),
    );
    await runTask(at, { batch: 1 });
    const kept = readRecords(at.factory.id, { plugin: "example.good" }, at.env);
    expect(kept.map((k) => k.record)).toMatchObject([
      { id: "one", link: { kind: "inside", path: "/tasks" } },
    ]);
  });
});

describe("a linked plugin that changed", () => {
  it("is not delivered an event it did not subscribe to when it was enabled", async () => {
    const at = await newHome();
    const folder = writePlugin(
      temp("p"),
      "example.more",
      plugin("return {};"),
      {
        ...FIELDS,
        events: EVERY.slice(0, 1),
      },
    );
    await at.ofs(["plugin", "link", folder]);
    await at.ofs([
      "plugin",
      "enable",
      "example.more",
      "--factory",
      "deliveries",
    ]);
    writePlugin(folder, "example.more", plugin("return {};"), FIELDS);
    await at.ofs(["run", "some work", "--detach"]);
    await at.ofs(["start", "--drain"]);
    const state = (await deliveries(at))["example.more"];
    expect(state?.lastError).toContain(
      "not started: it now subscribes to task.delivered@1, task.ended@1, gate.answered@1, gate.opened@0, task.paused@0, task.resumed@0, which it did not when it was enabled",
    );
    const doctor = await cli(["plugin", "doctor"], at);
    expect(doctor.out).toContain("FAILED: not started: it now subscribes to");
  });
});
