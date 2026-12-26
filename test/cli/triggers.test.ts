/**
 * `ofs triggers` (docs/cli.md): each poll trigger with its schedule, its last poll and when it is
 * next due, and one trigger's polls newest first. It reads only. The polls are made by
 * `ofs start --drain` on the runtime's clock, fixed and moved by hand (`triggers-helpers.ts`).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { factoryPaths } from "../../src/exec/home.js";
import { Store } from "../../src/exec/store.js";
import { BESIDE } from "../helpers/beside.js";
import { item, setup } from "./triggers-helpers.js";

/** An automation that starts one task at three; `first` is the head of its frontmatter. */
const scheduled = (first: string) =>
  `---\n${first}stage: report\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "0 3 * * *"\n---\nTidy up.\n`;

describe("ofs triggers: the list", BESIDE, () => {
  it("names the automation, its schedule, its last poll with counts and its next due time (AC1)", async () => {
    const t = await setup();
    t.items(item("a"), item("b"), item("c"));
    await t.poll();
    t.running();
    const r = await t.triggers();
    expect(r.code, r.err).toBe(0);
    expect(r.out).toBe(
      "trigger-factory/inbox  schedule */5 * * * *  (run: node list.mjs; maxItems 2)  last poll: 2026-03-04T10:05:30.000Z  ok; 3 items, 3 new, 2 started, 1 held, 0 refused  next due: 2026-03-04T10:10:00.000Z\n",
    );
    expect(r.out).not.toContain("no trigger fires");

    const j = await t.triggers("--json");
    expect(j.code, j.err).toBe(0);
    const view = JSON.parse(j.out);
    expect(view).toMatchObject({
      now: "2026-03-04T10:05:30.000Z",
      polling: true,
      factories: [
        {
          factory: { name: "trigger-factory" },
          triggers: [
            {
              automation: "inbox",
              schedule: ["*/5 * * * *"],
              run: "node list.mjs",
              maxItems: 2,
              timeoutSeconds: 120,
              nextDue: "2026-03-04T10:10:00.000Z",
              lastPoll: {
                at: "2026-03-04T10:05:30.000Z",
                result: "ok",
                items: 3,
                new: 3,
                held: ["c"],
                refused: [],
              },
            },
          ],
        },
      ],
    });
    expect(
      view.factories[0].triggers[0].lastPoll.started.map(
        (s: { key: string }) => s.key,
      ),
    ).toEqual(["a", "b"]);
  });

  it("says a trigger that never polled never did, and when it comes due", async () => {
    const t = await setup();
    t.running();
    const r = await t.triggers();
    expect(r.out).toBe(
      "trigger-factory/inbox  schedule */5 * * * *  (run: node list.mjs; maxItems 2)  last poll: never  next due: 2026-03-04T10:05:00.000Z\n",
    );
  });

  it("says a factory without a poll trigger has none, and exits with 0 (AC2)", async () => {
    const t = await setup({ trigger: false });
    const r = await t.triggers();
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain(
      "trigger-factory: no poll trigger or schedule fires by itself\n",
    );
    const j = JSON.parse((await t.triggers("--json")).out);
    expect(j.factories[0].triggers).toEqual([]);
  });

  it("lists a schedule that starts one task beside the polls, and none that its file switches off", async () => {
    const t = await setup();
    for (const [name, first] of [
      ["nightly", ""],
      ["asleep", "enabled: false\n"],
    ] as const) {
      mkdirSync(join(t.dir, "automations", name));
      writeFileSync(
        join(t.dir, "automations", name, "automation.md"),
        scheduled(first),
      );
    }
    t.running();
    const r = await t.triggers();
    expect(r.out.trimEnd().split("\n")).toEqual([
      expect.stringContaining("trigger-factory/inbox  "),
      "trigger-factory/nightly  schedule 0 3 * * *  (starts one task, stage report)  last start: never  next due: 2026-03-05T03:00:00.000Z",
    ]);
    const off = await t.triggers("asleep");
    expect(off.out).toContain("no starts yet");
    expect(off.out).toContain(
      "next due: never by itself; run it now with: ofs triggers run",
    );
  });

  it("keeps a request to run one now while a runner is on, and shows it on the trigger's line until it is taken", async () => {
    const t = await setup();
    t.running();
    // The factory may stand on either side of the command's name.
    const asked = await t.triggers(
      "--factory",
      "trigger-factory",
      "run",
      "inbox",
    );
    expect(asked.code, asked.err).toBe(0);
    expect(asked.out).toContain("trigger-factory/inbox: one poll asked for ");
    expect(asked.out).toContain("the runner takes it at its next look");
    expect(asked.out).not.toContain("no runner is running");
    expect((await t.triggers()).out).toMatch(
      /asked for 2026-03-04T10:00:30\.000Z by .+, waiting for the runner {2}next due/,
    );
    expect(t.runs()).toBe(0);
  });

  it("says the triggers are not polled and gives no due time when no ofs start runs (AC4)", async () => {
    const t = await setup();
    t.items(item("a"));
    await t.poll();
    const r = await t.triggers();
    expect(r.code, r.err).toBe(0);
    expect(r.err).toContain(
      "no ofs start process is running: no trigger fires",
    );
    expect(r.out).toMatch(
      /^trigger-factory\/inbox .* last poll: \S+ {2}ok; .* {2}next due: not polled \(no ofs start process is running\)\n$/,
    );
    expect(r.out).not.toMatch(/next due: \d/);
    const j = JSON.parse((await t.triggers("--json")).out);
    expect(j.polling).toBe(false);
    expect(j.factories[0].triggers[0]).not.toHaveProperty("nextDue");
    expect(j.factories[0].triggers[0].lastPoll.result).toBe("ok");
  });
});

describe(
  "ofs triggers: one line per trigger (X-triggers-oneline)",
  BESIDE,
  () => {
    it("prints exactly one line for each of three triggers, with schedule, last poll, counts and due time (AC1)", async () => {
      const names = ["fixes", "inbox", "reviews"];
      const t = await setup({ automations: names });
      t.items(item("a"));
      await t.poll();
      const start =
        "^trigger-factory\\/\\w+ {2}schedule \\*\\/5 \\* \\* \\* \\* {2}\\(run: node list\\.mjs; maxItems 2\\) {2}last poll: 2026-03-04T10:05:30\\.000Z {2}ok; 1 item, [01] new, [01] started, 0 held, 0 refused {2}next due: ";

      // No ofs start runs: still one line per trigger on standard output, each saying it is not polled.
      const stopped = await t.triggers();
      expect(stopped.code, stopped.err).toBe(0);
      const idle = stopped.out.trimEnd().split("\n");
      expect(idle).toHaveLength(3);
      for (const line of idle)
        expect(line).toMatch(
          new RegExp(
            `${start}not polled \\(no ofs start process is running\\)$`,
          ),
        );
      expect(stopped.err).toContain("no trigger fires");

      t.running();
      const r = await t.triggers();
      expect(r.code, r.err).toBe(0);
      expect(r.err).toBe("");
      const lines = r.out.trimEnd().split("\n");
      expect(lines).toHaveLength(3);
      expect(lines.map((l) => l.split("  ")[0]).toSorted()).toEqual(
        names.map((n) => `trigger-factory/${n}`),
      );
      for (const line of lines)
        expect(line).toMatch(new RegExp(`${start}2026-03-04T10:10:00\\.000Z$`));
    });

    it("puts a long failure reason on the trigger's line cut with a mark, and keeps it whole in --json and the polls (AC2, AC3)", async () => {
      const t = await setup();
      t.items(JSON.stringify({ key: "k".repeat(300), request: "Do it." }));
      await t.poll();
      t.running();
      const whole =
        "line 1 is not a valid item: `key` is longer than 256 characters";

      const r = await t.triggers();
      expect(r.code, r.err).toBe(0);
      expect(r.out).toBe(
        `trigger-factory/inbox  schedule */5 * * * *  (run: node list.mjs; maxItems 2)  last poll: 2026-03-04T10:05:30.000Z  failed: ${whole.slice(0, 59)}…; 0 items, 0 new, 0 started, 0 held, 0 refused  failed at least 1 poll in a row  next due: 2026-03-04T10:10:00.000Z\n`,
      );
      expect(r.out).not.toContain(whole);

      const j = JSON.parse((await t.triggers("--json")).out);
      expect(j.factories[0].triggers[0].lastPoll).toMatchObject({
        result: "failed",
        reason: whole,
      });

      // `ofs triggers <automation>` prints as before: a head, the due time, and each poll whole.
      const polls = await t.triggers("inbox");
      expect(polls.code, polls.err).toBe(0);
      expect(polls.out).toBe(
        [
          "trigger-factory/inbox  schedule */5 * * * *  (run: node list.mjs)",
          "next due: 2026-03-04T10:10:00.000Z",
          "last 1 of 1 poll, newest first:",
          `  2026-03-04T10:05:30.000Z  failed: ${whole}; 0 items, 0 new, 0 started, 0 held, 0 refused`,
          "",
        ].join("\n"),
      );
      const pj = JSON.parse((await t.triggers("inbox", "--json")).out);
      expect(pj.polls[0]).toMatchObject({ result: "failed", reason: whole });
    });

    it("says on the one line that a trigger never polled (AC4)", async () => {
      const t = await setup();
      const r = await t.triggers();
      expect(r.out).toBe(
        "trigger-factory/inbox  schedule */5 * * * *  (run: node list.mjs; maxItems 2)  last poll: never  next due: not polled (no ofs start process is running)\n",
      );
      expect(r.err).toBe(
        "no ofs start process is running: no trigger fires (start one with: ofs start)\n",
      );
    });
  },
);

describe("ofs triggers <automation>: the polls", BESIDE, () => {
  it("lists the polls newest first up to the limit, with started, held and refused keys and a failure's reason (AC3)", async () => {
    const t = await setup();
    // 10:05 ok: a and b start, c is held.
    t.items(item("a"), item("b"), item("c"));
    await t.poll();
    // 10:10 failed.
    writeFileSync(join(t.dir, "exit.txt"), "3");
    await t.poll();
    // 10:15 ok: c starts, d is refused.
    writeFileSync(join(t.dir, "exit.txt"), "0");
    t.items(item("c"), item("d", { ticket: "../up" }));
    await t.poll();

    const r = await t.triggers("inbox");
    expect(r.code, r.err).toBe(0);
    const lines = r.out.split("\n");
    const at = (time: string) =>
      lines.findIndex((l) => l.startsWith(`  2026-03-04T${time}`));
    expect(at("10:15:30")).toBeGreaterThan(-1);
    expect(at("10:15:30")).toBeLessThan(at("10:10:30"));
    expect(at("10:10:30")).toBeLessThan(at("10:05:30"));
    expect(r.out).toContain("last 3 of 3 polls, newest first:");
    expect(r.out).toContain(
      "  2026-03-04T10:10:30.000Z  failed: the command exited with code 3; 3 items, 1 new, 0 started, 0 held, 0 refused",
    );
    expect(r.out).toMatch(
      /\n {4}started t-\w+ \(a\), t-\w+ \(b\)\n {4}held c\n/,
    );
    expect(r.out).toMatch(
      /\n {4}started t-\w+ \(c\)\n {4}refused d: ticket "\.\.\/up" is not/,
    );

    const limited = await t.triggers("inbox", "--limit", "2");
    expect(limited.out).toContain("last 2 of 3 polls, newest first:");
    expect(limited.out).not.toContain("2026-03-04T10:05:30");

    const j = JSON.parse((await t.triggers("inbox", "--json")).out);
    expect(j).toMatchObject({
      factory: { name: "trigger-factory" },
      trigger: { automation: "inbox" },
      total: 3,
    });
    expect(j.polls.map((p: { at: string }) => p.at)).toEqual([
      "2026-03-04T10:15:30.000Z",
      "2026-03-04T10:10:30.000Z",
      "2026-03-04T10:05:30.000Z",
    ]);
    expect(j.polls[1]).toMatchObject({
      result: "failed",
      reason: "the command exited with code 3",
    });
    expect(j.polls[0].refused).toEqual([
      { key: "d", reason: expect.stringContaining('ticket "../up"') },
    ]);
  });

  it("fails with the automations there are for a name that is none (AC7)", async () => {
    const t = await setup();
    const r = await t.triggers("nope");
    expect(r.code).toBe(2);
    expect(r.err).toContain("nope is no automation; the automations: inbox");
  });

  it("refuses a --limit that is not a whole number of at least 1", async () => {
    const t = await setup();
    const r = await t.triggers("inbox", "--limit", "0");
    expect(r.code).toBe(2);
    expect(r.err).toContain("--limit takes a whole number of at least 1");
  });
});

describe("ofs triggers: reads only (AC5)", BESIDE, () => {
  it("runs no poll, starts no task and does not write the store, also when a poll is long overdue", async () => {
    const t = await setup();
    t.items(item("a"));
    await t.poll();
    t.items(item("a"), item("x"), item("y"));
    const paths = factoryPaths(
      { name: "trigger-factory", root: t.dir },
      {
        OFS_HOME: t.home,
      },
    );
    const digest = () => {
      const hash = createHash("sha256").update(readFileSync(paths.stateDb));
      const wal = `${paths.stateDb}-wal`;
      if (existsSync(wal)) hash.update(readFileSync(wal));
      return hash.digest("hex");
    };
    const count = () => {
      const s = Store.openReadOnly(paths);
      try {
        return {
          tasks: s.listTasks().length,
          polls: s.polls().length,
          armed: s.armedAt("inbox"),
        };
      } finally {
        s.close();
      }
    };
    const before = { runs: t.runs(), db: digest(), ...count() };
    // A day later, with a runtime process alive: the trigger is due, and only ofs start polls it.
    t.later();
    t.running();
    for (const args of [[], ["--json"], ["inbox"], ["inbox", "--json"]])
      expect((await t.triggers(...args)).code).toBe(0);
    expect({ runs: t.runs(), db: digest(), ...count() }).toEqual(before);
  });
});
