/**
 * The cron of a poll trigger (docs/execution.md, "Poll triggers"): what this runtime reads, and
 * when a schedule is next due, in UTC. Times are fixed numbers; no test reads the real clock.
 */
import { describe, expect, it } from "vitest";
import {
  type Cron,
  nextDue,
  parseCron,
  firesItself,
  readAutomations,
} from "../../src/load/poll.js";
import type { JsonObject } from "../../src/model/types.js";

const at = (iso: string) => Date.parse(iso);

function read(text: string): Cron {
  const cron = parseCron(text);
  if ("problem" in cron) throw new Error(cron.problem);
  return cron;
}

const next = (text: string, after: string) => {
  const due = nextDue(read(text), at(after));
  return due === undefined ? undefined : new Date(due).toISOString();
};

/** Why the cron cannot be read; undefined when it can. */
function problem(text: string): string | undefined {
  const cron = parseCron(text);
  return "problem" in cron ? cron.problem : undefined;
}

describe("poll trigger crons", () => {
  it("reads numbers, *, lists, ranges, steps and the three descriptors", () => {
    expect(next("*/15 * * * *", "2026-03-04T10:01:30Z")).toBe(
      "2026-03-04T10:15:00.000Z",
    );
    expect(next("0 9-17/4 * * *", "2026-03-04T13:00:00Z")).toBe(
      "2026-03-04T17:00:00.000Z",
    );
    expect(next("5,35 2 * * *", "2026-03-04T02:05:00Z")).toBe(
      "2026-03-04T02:35:00.000Z",
    );
    expect(next("@hourly", "2026-03-04T10:00:00Z")).toBe(
      "2026-03-04T11:00:00.000Z",
    );
    expect(next("@daily", "2026-03-04T10:00:00Z")).toBe(
      "2026-03-05T00:00:00.000Z",
    );
    // 2026-03-04 is a Wednesday; the next Sunday is 2026-03-08.
    expect(next("@weekly", "2026-03-04T10:00:00Z")).toBe(
      "2026-03-08T00:00:00.000Z",
    );
    // Sunday is 0 and 7.
    expect(next("0 0 * * 7", "2026-03-04T10:00:00Z")).toBe(
      "2026-03-08T00:00:00.000Z",
    );
  });

  it("matches either day field when both are restricted, and a leap day years ahead", () => {
    // The 10th of the month or a Friday: Friday 2026-03-06 comes first.
    expect(next("0 0 10 * 5", "2026-03-04T00:00:00Z")).toBe(
      "2026-03-06T00:00:00.000Z",
    );
    expect(next("0 0 29 2 *", "2026-03-04T00:00:00Z")).toBe(
      "2028-02-29T00:00:00.000Z",
    );
  });

  it("is due strictly after the time it is given", () => {
    expect(next("* * * * *", "2026-03-04T10:00:00Z")).toBe(
      "2026-03-04T10:01:00.000Z",
    );
  });

  it("refuses what it cannot read, saying why", () => {
    expect(problem("@every 1h")).toContain("not one of @hourly");
    expect(problem("@monthly")).toContain("not one of @hourly");
    expect(problem("* * * *")).toBe("it has 4 fields, not 5");
    expect(problem("61 * * * *")).toContain("minute");
    expect(problem("* * * JAN *")).toContain("month");
    expect(problem("*/0 * * * *")).toContain("step");
    expect(problem("1/2/3 * * * *")).toContain("two steps");
    expect(problem("5/10 * * * *")).toContain("a step needs * or a range");
    expect(problem("0 0 31 2 *")).toContain("never comes due");
  });
});

/** An automation as the loader gives it. */
function doc(name: string, data: JsonObject) {
  return {
    file: `automations/${name}/automation.md`,
    data,
    body: `\n${name} text.\n`,
  };
}

/** The poll triggers the runner fires by itself. */
const polled = (automations: Parameters<typeof readAutomations>[0]) =>
  readAutomations(automations).polls.filter(firesItself);

describe("which automations are fired", () => {
  const schedule = {
    provider: "schedule",
    event: "cron_fired",
    schedule: { cron: "@hourly" },
  };

  it("polls only an enabled automation with x-ofs.poll and a schedule trigger", () => {
    const triggers = polled({
      plain: doc("plain", { triggers: [schedule] }),
      hook: doc("hook", {
        triggers: [{ provider: "webhook", event: "received" }],
        "x-ofs": { poll: { run: "list" } },
      }),
      off: doc("off", {
        enabled: false,
        triggers: [schedule],
        "x-ofs": { poll: { run: "list" } },
      }),
      polled: doc("polled", {
        stage: "implement",
        triggers: [schedule],
        "x-ofs": { poll: { run: "list", maxItems: 3 } },
      }),
    });
    expect(triggers).toHaveLength(1);
    expect(triggers[0]).toMatchObject({
      automation: "polled",
      text: "polled text.",
      run: "list",
      timeoutMs: 120_000,
      maxItems: 3,
      stage: "implement",
      urgent: false,
    });
  });

  it("reads every other automation as one task, fired when it is on and its schedule is readable", () => {
    const found = readAutomations({
      nightly: doc("nightly", { stage: "implement", triggers: [schedule] }),
      off: doc("off", { enabled: false, triggers: [schedule] }),
      hook: doc("hook", {
        triggers: [{ provider: "webhook", event: "received" }],
      }),
      // One schedule that cannot be read keeps the other from firing it too.
      unread: doc("unread", {
        triggers: [schedule, { ...schedule, schedule: { cron: "@every 1h" } }],
      }),
    });
    expect(found.polls).toEqual([]);
    expect(
      found.tasks.map((task) => [task.automation, firesItself(task)]),
    ).toEqual([
      ["nightly", true],
      ["off", false],
      ["hook", false],
      ["unread", false],
    ]);
    expect(found.tasks[0]).toMatchObject({
      text: "nightly text.",
      stage: "implement",
      schedule: ["@hourly"],
    });
  });

  it("starts urgent tasks for `urgent: true` in x-ofs.poll, and for nothing else", () => {
    const urgentOf = (xOfs: JsonObject) =>
      polled({
        a: doc("a", { triggers: [schedule], "x-ofs": xOfs }),
      }).map((trigger) => trigger.urgent);
    expect(urgentOf({ poll: { run: "list", urgent: true } })).toEqual([true]);
    for (const value of [false, "true", 1, null])
      expect(urgentOf({ poll: { run: "list", urgent: value } })).toEqual([
        false,
      ]);
    expect(urgentOf({ urgent: true, poll: { run: "list" } })).toEqual([false]);
  });
});
