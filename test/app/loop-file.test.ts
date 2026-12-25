/** The schedule of a new loop as its file has it: the person's time, written for a runner in UTC. */
import { describe, expect, it } from "vitest";
import {
  cronOf,
  type LoopDraft,
  loopErrors,
  loopFile,
  type LoopSchedule,
  nextTimes,
  slugOf,
} from "../../src/app/act-automation-file.js";
import { nextDue, parseCron } from "../../src/load/poll.js";

const schedule = (
  repeat: LoopSchedule["repeat"],
  time: string,
  offsetMinutes = 0,
): LoopSchedule => ({ repeat, time, zone: "Area/City", offsetMinutes });

describe("the schedule of a loop", () => {
  it("is the person's time in UTC, on the day it is there", () => {
    expect(cronOf(schedule("hour", "06:00", 330))).toBe("0 * * * *");
    expect(cronOf(schedule("day", "06:00"))).toBe("0 6 * * *");
    expect(cronOf(schedule("day", "06:15", 330))).toBe("45 0 * * *");
    expect(cronOf(schedule("monday", "06:00", 60))).toBe("0 5 * * 1");
    // Monday morning in the east is Sunday in UTC, and Monday evening in the west is Tuesday.
    expect(cronOf(schedule("monday", "06:00", 600))).toBe("0 20 * * 0");
    expect(cronOf(schedule("monday", "20:00", -480))).toBe("0 4 * * 2");
  });

  it("comes next when the runner's own reading of the cron says it does", () => {
    const now = Date.parse("2026-12-23T10:30:00Z");
    for (const one of [
      schedule("hour", "00:00", 330),
      schedule("day", "10:30"),
      schedule("day", "06:15", 330),
      schedule("monday", "06:00", 600),
      schedule("monday", "20:00", -480),
      schedule("monday", "00:00"),
    ]) {
      const cron = parseCron(cronOf(one));
      if ("problem" in cron) throw new Error(cron.problem);
      const due: number[] = [];
      for (let at = now; due.length < 3; at = due.at(-1) ?? at)
        due.push(nextDue(cron, at) ?? Number.NaN);
      expect(nextTimes(one, now, 3)).toEqual(due);
    }
  });
});

const LOOP: LoopDraft = {
  name: " Größe, daily! ",
  watch: { kind: "command", run: "node list.mjs" },
  schedule: schedule("day", "06:15", 330),
  tell: "",
  maxOpen: 2,
  on: false,
};

describe("the file of a loop", () => {
  it("has a folder from its name, and says the person's time beside the one in UTC", () => {
    const { path, text } = loopFile(LOOP);
    expect(path).toBe("automations/gro-e-daily/automation.md");
    expect(text).toBe(`---
displayName: "Größe, daily!"
enabled: false
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      # In UTC: 06:15 in Area/City while it is UTC+05:30
      cron: "45 0 * * *"
x-ofs:
  loop: self-improvement
  poll:
    run: "node list.mjs"
    maxOpen: 2
---
`);
    // The page shows what is typed, and the server writes it without the spaces around it.
    const typed = { kind: "command", run: "  node list.mjs " } as const;
    expect(loopFile({ ...LOOP, watch: typed }).text).toBe(text);
    expect(slugOf(`${"a".repeat(62)} b`)).toBe("a".repeat(62));
  });

  it("is refused at the field that is wrong", () => {
    expect(loopErrors(LOOP)).toEqual({});
    expect(
      loopErrors({
        ...LOOP,
        name: "日本",
        maxOpen: Number.NaN,
        schedule: { ...LOOP.schedule, time: "" },
        watch: {
          kind: "problems",
          problems: "",
          min: 0,
          tasks: 1.5,
          days: 1,
        },
      }),
    ).toEqual({
      name: expect.stringContaining("at least one letter"),
      maxOpen: "A whole number, 1 or more.",
      time: "A time, as 06:00.",
      problems: "Choose a problem.",
      min: "A whole number, 1 or more.",
      tasks: "A whole number, 1 or more.",
    });
  });
});
