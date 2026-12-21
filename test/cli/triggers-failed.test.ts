/**
 * `ofs triggers --failed` (docs/cli.md): only the triggers whose last poll failed, and an exit
 * code a monitor can read; and the run of failed polls on every trigger's line and in `--json`.
 */
import { describe, expect, it } from "vitest";
import { failing, item, setup } from "./triggers-helpers.js";

describe("ofs triggers --failed: the triggers whose last poll failed", () => {
  it("lists only the trigger whose last poll failed and exits with 1, also with --json (X-triggers-failed AC1)", async () => {
    const t = await setup({ quiet: true });
    t.items(item("a"));
    failing(t.dir, true);
    await t.poll();
    const all = await t.triggers();
    expect(all.out).toContain("trigger-factory/quiet  schedule");
    expect(all.out).toContain("trigger-factory/inbox  schedule");

    const r = await t.triggers("--failed");
    expect(r.code, r.err).toBe(1);
    expect(r.out).toMatch(
      /^trigger-factory\/inbox {2}schedule \*\/5 \* \* \* \* {2}.* {2}last poll: 2026-03-04T10:05:30\.000Z {2}failed: the command exited with code 3; .* {2}failed at least 1 poll in a row {2}next due: .*\n$/,
    );
    expect(r.out).not.toContain("quiet");
    expect(r.err).not.toContain("no trigger's last poll failed");

    const j = await t.triggers("--failed", "--json");
    expect(j.code, j.err).toBe(1);
    const view = JSON.parse(j.out);
    expect(view.factories).toHaveLength(1);
    expect(
      view.factories[0].triggers.map(
        (x: { automation: string }) => x.automation,
      ),
    ).toEqual(["inbox"]);
  });

  it("says no trigger's last poll failed and exits with 0 when every last poll succeeded or none polled (X-triggers-failed AC2)", async () => {
    const t = await setup({ quiet: true });
    const never = await t.triggers("--failed");
    expect(never.code, never.err).toBe(0);
    expect(never.err).toContain("no trigger's last poll failed\n");
    expect(never.out).toBe("");

    t.items(item("a"));
    failing(t.dir, true);
    await t.poll();
    failing(t.dir, false);
    await t.poll();
    t.running();
    const ok = await t.triggers("--failed");
    expect(ok.code, ok.err).toBe(0);
    expect(ok.err).toBe("no trigger's last poll failed\n");
    expect(ok.out).toBe("");
    const j = await t.triggers("--failed", "--json");
    expect(j.code, j.err).toBe(0);
    expect(JSON.parse(j.out).factories).toEqual([]);
  });

  it("says how many polls in a row failed, and 'at least' when every kept poll failed (X-triggers-failed AC3)", async () => {
    const t = await setup();
    t.items(item("a"));
    await t.poll();
    failing(t.dir, true);
    await t.poll();
    await t.poll();
    await t.poll();
    t.running();
    for (const args of [[], ["--failed"]]) {
      const r = await t.triggers(...args);
      expect(r.out).toBe(
        "trigger-factory/inbox  schedule */5 * * * *  (run: node list.mjs; maxItems 2)  last poll: 2026-03-04T10:20:30.000Z  failed: the command exited with code 3; 1 item, 0 new, 0 started, 0 held, 0 refused  failed 3 polls in a row  next due: 2026-03-04T10:25:00.000Z\n",
      );
      const j = JSON.parse((await t.triggers(...args, "--json")).out);
      expect(j.factories[0].triggers[0]).toMatchObject({
        failedInRow: 3,
        failedInRowAtLeast: false,
      });
    }

    const all = await setup();
    failing(all.dir, true);
    all.items(item("a"));
    await all.poll();
    await all.poll();
    const r = await all.triggers();
    expect(r.out).toContain("  failed at least 2 polls in a row  next due:");
    const j = JSON.parse((await all.triggers("--json")).out);
    expect(j.factories[0].triggers[0]).toMatchObject({
      failedInRow: 2,
      failedInRowAtLeast: true,
    });
  });

  it("gives a trigger that never polled, or whose last poll succeeded, a count of 0 and no count on its line", async () => {
    const t = await setup({ quiet: true });
    const zero = { failedInRow: 0, failedInRowAtLeast: false };
    const before = JSON.parse((await t.triggers("--json")).out);
    for (const trigger of before.factories[0].triggers) {
      expect(trigger).not.toHaveProperty("lastPoll");
      expect(trigger).toMatchObject(zero);
    }
    t.items(item("a"));
    await t.poll();
    const r = await t.triggers();
    expect(r.out).not.toContain("in a row");
    const j = JSON.parse((await t.triggers("--json")).out);
    for (const trigger of j.factories[0].triggers) {
      expect(trigger.lastPoll.result).toBe("ok");
      expect(trigger).toMatchObject(zero);
    }
  });

  it("keeps the exit code 0 without --failed when a last poll failed (X-triggers-failed AC4)", async () => {
    const t = await setup();
    t.items(item("a"));
    failing(t.dir, true);
    await t.poll();
    for (const args of [[], ["--json"]]) {
      const r = await t.triggers(...args);
      expect(r.code, r.err).toBe(0);
    }
    expect((await t.triggers()).out).toContain(
      "failed at least 1 poll in a row",
    );
  });

  it("refuses --failed with an automation's name (X-triggers-failed AC5)", async () => {
    const t = await setup();
    const r = await t.triggers("inbox", "--failed");
    expect(r.code).toBe(2);
    expect(r.err).toContain(
      "error: --failed cannot be combined with an automation (inbox)",
    );
    expect(r.out).toBe("");
  });
});
