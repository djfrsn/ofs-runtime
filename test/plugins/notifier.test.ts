/**
 * The notifier example (docs/plugins.md, "A second example: notifier"): in the host, with a real
 * plugin process and tasks run by `ofs start`; and its two functions, the record an event leaves
 * and the list of what waits.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type Wait,
  waitingView,
  waitOf,
} from "../../examples/plugins/notifier/src/waits.js";
import { checkView } from "../../src/app/view.js";
import { reply } from "../../src/exec/fake-agent.js";
import { readRecords } from "../../src/plugins/extension-store.js";
import {
  fakeDrivers,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
} from "../runtime/helpers.js";
import {
  builtExample,
  deliveries,
  type Home,
  newHome,
  published,
} from "./deliver-helpers.js";

const temp = useTemp();
const ID = "example.notifier";
const GATE_WAITS = "the gate ship of stage implement waits for an answer";

async function enableNotifier(at: Home, how: "install" | "link") {
  await at.ofs(["plugin", how, await builtExample(temp, "notifier")]);
  await at.ofs(["plugin", "enable", ID, "--factory", "deliveries"]);
}

/** Every record the host keeps, without what the host adds. */
const kept = (at: Home) =>
  readRecords(at.factory.id, {}, at.env).map(({ record }) => record);

/** The one record a task has to have, of its latest published event. */
const only = (at: Home, task: string, kind: string, words: string) => [
  {
    record: "observation",
    id: task,
    task,
    time: present(published(at).at(-1), "an event").event.time,
    kind,
    status: expect.any(String),
    text: `${task}: ${words}`,
  },
];

describe("the notifier in the host", () => {
  it("installs, works, and declares one view and no job", async () => {
    const at = await newHome(temp);
    await enableNotifier(at, "install");
    const doctor = await at.ofs(["plugin", "doctor", ID]);
    expect(doctor).toContain("installed, digest matches");
    expect(doctor).toMatch(/deliveries \(\S+\): works/);
    const runs = join(at.home, "plugins", "runs", ID);
    const [file = ""] = readdirSync(runs);
    expect(JSON.parse(readFileSync(join(runs, file), "utf8"))).toMatchObject({
      registered: {
        events: ["gate.opened", "gate.answered", "task.ended"],
        jobs: [],
        views: [
          {
            id: "example.notifier/waiting",
            attach: "page",
            title: "Waiting",
            components: 0,
          },
        ],
      },
    });
  });

  it("records a gate that waits, and marks it done once it is answered", async () => {
    const at = await newHome(temp);
    await enableNotifier(at, "link");
    const task = taskIdFrom(await at.ofs(["run", "some work", "--detach"]));
    const out = await at.ofs(["start", "--drain"]);
    expect(kept(at)).toEqual(only(at, task, "wait.gate", GATE_WAITS));

    const gate = present(/\((g-[a-z0-9]+)\)/.exec(out)?.[1], "a gate");
    await at.ofs(["answer", gate, "approve", "--no-run"]);
    await at.ofs(["start", "--drain"]);
    expect(kept(at)).toEqual(
      only(at, task, "wait.done", "the task ended: completed"),
    );
    // The opening, the answer and the end.
    expect((await deliveries(at))[ID]).toMatchObject({
      delivered: 3,
      failures: 0,
    });
  });

  it("records a failed task, marks it done when resolved, and a later wait as active", async () => {
    const failing = fakeDrivers(
      sampleRules([
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done({ summary: "nothing" }),
        },
      ]),
    );
    let agents = failing;
    const at = await newHome(temp, { factory: (ctx) => agents.factory(ctx) });
    await enableNotifier(at, "link");
    const task = taskIdFrom(await at.ofs(["run", "some work", "--detach"]));
    await at.ofs(["start", "--drain"]);
    expect(kept(at)).toEqual(only(at, task, "wait.failed", "the task failed"));

    await at.ofs(["resolve", task, "--note", "done by hand"]);
    await at.ofs(["start", "--drain"]);
    expect(kept(at)).toEqual(
      only(at, task, "wait.done", "the failed task was resolved by hand"),
    );

    // Retried with an agent that does the work, it reaches its gate.
    agents = fakeDrivers();
    await at.ofs(["retry", task, "--no-run"]);
    await at.ofs(["start", "--drain"]);
    expect(kept(at)).toEqual(only(at, task, "wait.gate", GATE_WAITS));
  });
});

const TIME = "2026-12-23T10:00:00.000Z";
const gate = { gate: "ship", stage: "build", time: TIME };
const end = { type: "task.ended", time: TIME, resolved: false } as const;

describe("the record an event leaves", () => {
  const task = { id: "t-1", ticket: "ABC-1", name: "a name" };

  it.each([
    [{ ...gate, type: "gate.opened" as const }, "wait.gate", "pending"],
    [{ ...gate, type: "gate.answered" as const }, "wait.done", "good"],
    [{ ...end, outcome: "failed" as const }, "wait.failed", "bad"],
    [
      { ...end, outcome: "failed" as const, resolved: true },
      "wait.done",
      "good",
    ],
    [{ ...end, outcome: "completed" as const }, "wait.done", "neutral"],
    [{ ...end, outcome: "cancelled" as const }, "wait.done", "neutral"],
  ])("%o: %s", (event, kind, status) => {
    const record = waitOf({ ...event, task });
    expect(record).toMatchObject({ id: "t-1", task: "t-1", time: TIME });
    expect([record.kind, record.status]).toEqual([kind, status]);
    expect(record.text).toMatch(/^ABC-1: /);
    // Delivered again it is the same record, which the host puts in the place of the first.
    expect(waitOf({ ...event, task })).toEqual(record);
  });

  it("is never longer than the host takes", () => {
    const long = { id: "t-1", name: "n".repeat(3000) };
    const record = waitOf({ ...gate, type: "gate.opened", task: long });
    expect(record.text).toHaveLength(2000);
  });
});

/** A wait of the task `t-<n>` that began `minutes` before `TIME`. */
const wait = (n: number, minutes: number, kind: Wait["kind"]): Wait => ({
  record: "observation",
  id: `t-${n}`,
  task: `t-${n}`,
  time: new Date(Date.parse(TIME) - minutes * 60_000).toISOString(),
  kind,
  status: "pending",
  text: `t-${n}: waits`,
});

const waited = (value: number) => ({ type: "number", value, unit: "min" });

describe("the list of what waits", () => {
  it("is a valid view of the active waits, oldest first, with how long", () => {
    const records = [
      wait(1, 5, "wait.gate"),
      wait(2, 90, "wait.done"),
      wait(3, 1500, "wait.failed"),
      wait(4, 61, "wait.gate"),
    ];
    const view = waitingView(records, Date.parse(TIME));
    expect(checkView(view)).toMatchObject({ ok: true, missing: [] });
    expect(view.body).toMatchObject([
      {
        type: "table",
        rows: [
          { id: "t-3", cells: { waited: waited(1500) } },
          { id: "t-4", cells: { waited: waited(61) } },
          { id: "t-1", cells: { waited: waited(5) } },
        ],
      },
    ]);
  });

  it("is valid when nothing waits, and under the limits when much does", () => {
    expect(checkView(waitingView([], 0)).ok).toBe(true);
    const many = Array.from({ length: 201 }, (_, n) => ({
      ...wait(n, n, "wait.gate"),
      text: "é".repeat(2000),
    }));
    const view = waitingView(many, Date.parse(TIME));
    expect(checkView(view).ok).toBe(true);
    expect(view.body[1]).toEqual({
      type: "text",
      text: "Not listed, and newer: 101.",
    });
  });
});
