/**
 * Schedules that start a task (docs/execution.md): at a due time one task starts with the
 * automation's text and stage, once over a restart and with two runners, late once after a time
 * without a runner, and never for an automation its file switches off. The clock is the runtime's,
 * fixed and moved by hand; no test sleeps or reads the real clock.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { useTemp } from "./helpers.js";
import { HOUR, NAME, scheduleFactory, type Written } from "./schedule-kit.js";

const temp = useTemp("file");
const setup = (first?: Written, factoryExtra?: string) =>
  scheduleFactory(temp, first, factoryExtra);

describe("schedules: a due time", () => {
  it("starts one task with the automation's request and stage, and the record names the automation (AC1)", async () => {
    const t = await setup({ extra: "stage: report\n" });
    expect(t.created()).toEqual([]);
    t.pass(HOUR);
    const out = await t.runner();
    const [event, ...rest] = t.created();
    expect(rest).toEqual([]);
    expect(event?.payload).toMatchObject({
      request: "Tidy the shelves.\n\nLeave the labels.",
      trigger: {
        automation: "nightly",
        key: "2026-03-04T11:00:00.000Z",
        by: "schedule",
      },
      actor: { kind: "runtime" },
    });
    const taskId = event?.taskId ?? "";
    expect(out).toContain(
      `schedule ${NAME}/nightly, due 2026-03-04T11:00:00.000Z: started ${taskId}`,
    );
    // At its stage, and not at the blueprint's start.
    expect(t.read((s) => s.visits(taskId))).toEqual({ report: 1 });
    expect(t.records()).toEqual([
      expect.objectContaining({
        ran: "task",
        result: "ok",
        started: [{ key: "2026-03-04T11:00:00.000Z", taskId }],
      }),
    ]);
    const shown = await t.ofs(["show", taskId]);
    expect(shown.out).toContain(
      "started by: automation nightly, its schedule due 2026-03-04T11:00:00.000Z\n",
    );
  });

  it("starts one late task for all the times missed while no runner was on (AC2)", async () => {
    const t = await setup();
    t.pass(30 * HOUR);
    await t.runner();
    expect(t.created()).toHaveLength(1);
    // The next one is the next full hour, not the missed ones.
    await t.runner();
    expect(t.created()).toHaveLength(1);
    t.pass(HOUR);
    await t.runner();
    expect(t.created()).toHaveLength(2);
  });

  it("starts one task when the runner is restarted, and one with two runners at once (AC3)", async () => {
    const t = await setup();
    t.pass(HOUR);
    await t.runner();
    await t.runner();
    expect(t.created()).toHaveLength(1);

    t.pass(HOUR);
    const runners = [t.scheduler(), t.scheduler()];
    await Promise.all(runners.map(({ look }) => look()));
    await Promise.all(runners.map(({ look }) => look()));
    expect(t.created()).toHaveLength(2);
    expect(t.records()).toHaveLength(2);
    // One said it started the task, the other said nothing.
    expect(runners.flatMap(({ lines }) => lines)).toHaveLength(1);
  });

  it("starts nothing for an automation its file switches off, nor late when it is on again (AC4)", async () => {
    const t = await setup({ enabled: false });
    t.pass(5 * HOUR);
    await t.runner();
    expect(t.created()).toEqual([]);
    t.write();
    t.pass(60_000);
    await t.runner();
    expect(t.created()).toEqual([]);
    // Switched off after it was on: what passes meanwhile is not late either.
    t.write({ enabled: false });
    t.pass(5 * HOUR);
    await t.runner();
    t.write();
    await t.runner();
    expect(t.created()).toEqual([]);
    t.pass(HOUR);
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });

  it("does not poll for one its file switches off, also between two readings of the files (AC4)", async () => {
    const cron = "* * * * *";
    const extra = "x-ofs:\n  poll:\n    run: node list.mjs\n";
    /** The polls of one runner that looks twice, and has read the files only at its first look. */
    const polled = async (written: Written) => {
      const t = await setup({ cron, extra, ...written });
      writeFileSync(join(t.dir, "list.mjs"), "");
      const { look } = t.scheduler();
      await look();
      t.pass(40_000);
      await look();
      return t.records();
    };
    expect(await polled({ enabled: false })).toEqual([]);
    expect(await polled({})).toHaveLength(1);
  });

  it("counts a schedule that was written anew from when the runner sees it", async () => {
    const t = await setup();
    t.write({ cron: "*/10 * * * *" });
    t.pass(5 * HOUR);
    await t.runner();
    expect(t.created()).toEqual([]);
    t.pass(10 * 60_000);
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });

  it("records a start that is refused with its reason, and tries again only at the next time", async () => {
    const t = await setup({ body: "" });
    t.pass(HOUR);
    const out = await t.runner();
    expect(out).toContain("nothing started: its file has no text");
    await t.runner();
    expect(t.records()).toEqual([
      expect.objectContaining({
        ran: "task",
        result: "failed",
        started: [],
        reason: expect.stringContaining("no text under the frontmatter"),
      }),
    ]);
    t.write();
    t.pass(HOUR);
    await t.runner();
    expect(t.created()).toHaveLength(1);
  });
});
