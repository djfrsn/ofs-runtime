// @module-tag protection
/**
 * Running an automation now (docs/execution.md, "Running an automation now"): who may ask, what
 * waits for a runner, and what is refused at once. The clock is the runtime's, fixed and moved by
 * hand; no test sleeps or reads the real clock.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { personEnv, useTemp } from "./helpers.js";
import {
  NAME,
  PROPOSED,
  REQUIRED,
  scheduleFactory,
  type Written,
} from "./schedule-kit.js";

const temp = useTemp("file");
const setup = (first?: Written, factoryExtra?: string) =>
  scheduleFactory(temp, first, factoryExtra);

describe("running an automation now", () => {
  it("starts the task at the runner's next look, and records who asked, also when it is off (AC5)", async () => {
    const t = await setup({ enabled: false });
    const asked = await t.ofs(["triggers", "run", "nightly"]);
    expect(asked.code, asked.err).toBe(0);
    expect(asked.out).toContain(
      `${NAME}/nightly: one task asked for 2026-03-04T10:00:30.000Z by `,
    );
    await t.runner();
    const [event, ...rest] = t.created();
    expect(rest).toEqual([]);
    expect(event?.payload).toMatchObject({
      trigger: {
        automation: "nightly",
        key: "2026-03-04T10:00:30.000Z",
        by: "asked",
      },
      actor: { kind: "person", via: "cli" },
    });
    expect(t.records()).toEqual([
      expect.objectContaining({
        ran: "task",
        asked: expect.objectContaining({ kind: "person", via: "cli" }),
      }),
    ]);
    // Asked once, run once.
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });

  it("says that nothing starts until a runner is on, and keeps one request for two (AC6)", async () => {
    const t = await setup();
    const first = await t.ofs(["triggers", "run", "nightly"]);
    expect(first.out).toContain(
      "no runner is running: nothing starts until one is on; start one with: ofs start\n",
    );
    expect(t.created()).toEqual([]);
    t.pass(1000);
    const again = await t.ofs(["triggers", "run", "nightly", "--json"]);
    expect(JSON.parse(again.out)).toMatchObject({
      automation: "nightly",
      does: "task",
      kept: false,
      runnerAlive: false,
      ask: { at: "2026-03-04T10:00:30.000Z" },
    });
    const listed = await t.ofs(["triggers", "nightly"]);
    expect(listed.out).toContain("asked for 2026-03-04T10:00:30.000Z by ");
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });

  it("polls once for an automation with a poll, off or not due, and records who asked (AC5)", async () => {
    const t = await setup({
      enabled: false,
      extra: "x-ofs:\n  poll:\n    run: node list.mjs\n",
    });
    writeFileSync(
      join(t.dir, "list.mjs"),
      `console.log(JSON.stringify({ key: "a", request: "Do a." }));\n`,
    );
    const asked = await t.ofs(["triggers", "run", "nightly"]);
    expect(asked.out).toContain("one poll asked for");
    await t.runner();
    expect(t.created().map((e) => e.payload)).toMatchObject([
      { trigger: { automation: "nightly", key: "a" } },
    ]);
    await t.runner();
    expect(t.records()).toEqual([
      expect.objectContaining({
        items: 1,
        asked: expect.objectContaining({ kind: "person" }),
      }),
    ]);
  });
});

describe("who asks for it, and what is refused", () => {
  it("lets an agent ask for one that is on, as an agent, and refuses it one that is off", async () => {
    const t = await setup();
    const agent = { ...personEnv(), CLAUDECODE: "1" };
    const on = await t.ofs(["triggers", "run", "nightly"], agent);
    expect(on.code, on.err).toBe(0);
    await t.runner();
    expect(t.created().map((e) => e.payload)).toMatchObject([
      { actor: { kind: "agent" } },
    ]);
    t.write({ enabled: false });
    const off = await t.ofs(["triggers", "run", "nightly"], agent);
    expect(off.code).toBe(2);
    expect(off.err).toContain("only a person runs such an automation");
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });

  it("does not run for an agent one that was switched off while the request waited", async () => {
    const t = await setup();
    await t.ofs(["triggers", "run", "nightly"], {
      ...personEnv(),
      CLAUDECODE: "1",
    });
    t.write({ enabled: false });
    const out = await t.runner();
    expect(out).toContain("only a person runs such an automation");
    expect(t.created()).toEqual([]);
    expect(t.records()).toEqual([
      expect.objectContaining({ result: "failed" }),
    ]);
  });

  it.each([true, false])(
    "runs for a person one that was switched off while an agent's request waited (a poll: %s)",
    async (poll) => {
      const extra = poll ? "x-ofs:\n  poll:\n    run: node list.mjs\n" : "";
      const t = await setup({ extra });
      writeFileSync(
        join(t.dir, "list.mjs"),
        `console.log(JSON.stringify({ key: "a", request: "Do a." }));\n`,
      );
      const agent = { ...personEnv(), CLAUDECODE: "1" };
      await t.ofs(["triggers", "run", "nightly"], agent);
      t.write({ enabled: false, extra });
      t.pass(1000);
      const asked = await t.ofs(["triggers", "run", "nightly", "--json"]);
      expect(JSON.parse(asked.out)).toMatchObject({
        kept: true,
        ask: { at: "2026-03-04T10:00:31.000Z", by: { kind: "person" } },
      });
      // The agent's is refused once, on the record; the person's runs.
      await t.runner();
      await t.runner();
      expect(t.created()).toHaveLength(1);
      expect(t.records()).toMatchObject([
        { result: "ok", asked: { kind: "person" } },
        {
          result: "failed",
          asked: { kind: "agent" },
          reason: expect.stringContaining("only a person runs"),
        },
      ]);
    },
  );

  it("refuses at once a request whose task the factory would refuse", async () => {
    const proposed = await setup({ extra: "stage: implement\n" }, PROPOSED);
    const r = await proposed.ofs(["triggers", "run", "nightly"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain("starts at stage criteria, not at implement");
    expect(proposed.read((s) => s.automations.asks())).toEqual([]);
    // Without a stage the task starts at the one that proposes.
    proposed.write();
    const ok = await proposed.ofs(["triggers", "run", "nightly"]);
    expect(ok.code, ok.err).toBe(0);
    await proposed.runner();
    const taskId = proposed.created()[0]?.taskId ?? "";
    expect(proposed.read((s) => s.visits(taskId))).toMatchObject({
      criteria: 1,
    });

    const required = await setup({}, REQUIRED);
    const none = await required.ofs(["triggers", "run", "nightly"]);
    expect(none.code).toBe(2);
    expect(none.err).toContain("requires acceptance criteria");
  });

  it("names the automations there are for a name that is none", async () => {
    const t = await setup();
    const r = await t.ofs(["triggers", "run", "weekly"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain(
      `weekly is no automation of ${NAME}; it has: nightly`,
    );
  });

  it("records a request for an automation that is gone, and starts nothing", async () => {
    const t = await setup();
    t.read((s) =>
      s.automations.ask("gone", t.clock(), {
        kind: "person",
        name: "sam",
        via: "cli",
      }),
    );
    expect(await t.runner()).toContain("have no such automation");
    expect(t.read((s) => s.recentPolls("gone", 5).polls)).toEqual([
      expect.objectContaining({ result: "failed" }),
    ]);
    expect(t.read((s) => s.automations.asks())).toEqual([]);
  });
});
