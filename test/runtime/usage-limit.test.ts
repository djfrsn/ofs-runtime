/**
 * Tasks whose agent has reached its usage limit, under the runner (docs/execution.md, "An agent at
 * its usage limit"): they wait without a slot, a turn or a line in the log, one of them tries when
 * it is time, and the others follow. The last tests measure what a night at a limit costs.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { OfsEvent } from "../../src/exec/events.js";
import { taskTimes } from "../../src/exec/times.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import { HarnessError } from "../../src/harness/errors.js";
import { listedCounts } from "../../src/ui/server/api/overview-counts.js";
import { FactoryIndex } from "../../src/ui/server/index-cache.js";
import { useTemp } from "./helpers.js";
import { EVENING, HOUR, limitedHome, MINUTE } from "./limit-kit.js";

const temp = useTemp();
const RESET = EVENING + 8 * HOUR;
const CLAUDE = "claude-code";
/** The hour as the machine of the test shows it, whatever its time zone. */
const clockTime = (at: number) =>
  new Date(at).toLocaleString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

const typesOf = (events: readonly OfsEvent[]) => events.map(({ type }) => type);

/** Tasks of the limited factory that met the limit in the evening. */
async function eveningWith(count: number, options = { says: true }) {
  const home = await limitedHome(temp);
  await home.parallel(1);
  home.limit(CLAUDE, { until: RESET, ...options });
  const ids = await home.create(count);
  await home.drain();
  const [first = ""] = ids;
  return { ...home, ids, first };
}

describe("a turn refused for a usage limit", () => {
  it("leaves its task waiting until the reset, with no attempt used, and says for what (AC1)", async () => {
    const home = await eveningWith(1);
    const { first } = home;
    expect(home.statuses(home.ids)).toEqual(["waiting_retry"]);
    const store = home.storeOf();
    expect(typesOf(store.events(first))).not.toContain("error");
    expect(typesOf(store.events(first))).not.toContain("task.failed");
    expect(verifyTaskState(store, first)).toMatchObject({ consistent: true });

    const line = `claude-code has reached its weekly limit until`;
    const shown = await home.ofs("show", first);
    expect(shown.out).toContain(`waiting: ${line}`);
    expect(shown.out).toContain(clockTime(RESET));
    const listed = await home.ofs("tasks");
    expect(listed.out).toContain(line);
    const json = await home.ofs("show", first, "--json");
    expect(JSON.parse(json.out)).toMatchObject({
      status: "waiting_retry",
      waiting: expect.stringContaining(line),
      retryDueAt: new Date(RESET + MINUTE).toISOString(),
    });
  });

  it("says that a task is trying only while one is", async () => {
    const home = await eveningWith(1);
    // The reset passes while no runner is alive.
    home.clock.now = RESET + MINUTE;
    const due = await home.ofs("show", home.first);
    expect(due.out).toContain("weekly limit; it is time to try again");
    expect(due.out).not.toContain("is trying");
    home.storeOf().agentLimits.take(CLAUDE, home.first);
    const trying = await home.ofs("show", home.first);
    expect(trying.out).toContain("one task is trying whether it is over");
  });

  it("goes on after the reset as the same attempt of the same conversation (AC8)", async () => {
    const home = await eveningWith(1);
    home.clock.now = RESET + MINUTE;
    await home.drain();
    expect(home.statuses(home.ids)).toEqual(["waiting_gate"]);
    const [before, after] = home.asked;
    expect(before).toMatchObject({ refused: true, attempt: 1 });
    expect(after).toMatchObject({
      refused: false,
      attempt: 1,
      sessionKey: before?.sessionKey,
    });
    const store = home.storeOf();
    expect(store.visitCount(home.first, "implement")).toBe(1);
    // The night is a wait, and no agent's time: the refused turn ended in the evening.
    const { task } = taskTimes(
      store.events(home.first),
      store.turns(home.first),
    );
    expect(task).toMatchObject({ turns: 1, turnsUnfinished: 1 });
    expect(task.kinds["machine-wait"]).toBe(8 * HOUR + MINUTE);
  });

  it("is another thing than a failure whose message names a limit (AC7)", async () => {
    const home = await limitedHome(temp);
    const error = new HarnessError(
      "protocol",
      CLAUDE,
      "Internal error: Prompt exceeds the token limit of the model",
    );
    home.limit(CLAUDE, { until: RESET, says: true, error });
    const [id = ""] = await home.create(1);
    await home.drain();
    const types = typesOf(home.storeOf().events(id));
    expect(types).toContain("error");
    expect(types).not.toContain("turn.limited");
    expect(home.statuses([id])).not.toEqual(["waiting_retry"]);
    expect(home.storeOf().agentLimits.standing(CLAUDE)).toBeUndefined();
  });

  it("does not keep a task from being cancelled", async () => {
    const home = await eveningWith(1);
    const cancelled = await home.ofs("cancel", home.first);
    expect(cancelled.code, cancelled.err).toBe(0);
    home.clock.now = RESET + MINUTE;
    await home.drain();
    expect(home.statuses(home.ids)).toEqual(["cancelled"]);
    expect(home.asked).toHaveLength(1);
  });
});

describe("one wait for every task of the agent", () => {
  it("asks nothing until the reset; then one asks first and the others follow (AC2)", async () => {
    const home = await eveningWith(10);
    expect(home.statuses(home.ids)).toEqual(
      home.ids.map(() => "waiting_retry"),
    );
    expect(home.asked).toHaveLength(1);
    // The Dashboard has one line for the ten.
    const none = new Set<string>();
    const card = {
      atOpenGate: none,
      blocked: none,
      everHeld: [],
      byHand: none,
    };
    const store = home.storeOf();
    const index = new FactoryIndex(store);
    index.refresh();
    const asked = {
      index,
      moment: {
        runner: () => true,
        pool: () => undefined,
        calls: () => new Map(),
      },
      now: home.clock.now,
    };
    expect(listedCounts(store, card, asked)).toMatchObject({
      retrying: { length: 10 },
      limits: [
        expect.stringMatching(
          /^claude-code has reached its weekly limit until/,
        ),
      ],
    });
    await home.parallel(4);
    home.clock.now = RESET;
    await home.drain();
    // The margin: the agent's clock and this one differ.
    expect(home.asked).toHaveLength(1);

    home.clock.now = RESET + MINUTE;
    await home.drain();
    expect(home.statuses(home.ids)).toEqual(home.ids.map(() => "waiting_gate"));
    const morning = home.asked.slice(1);
    expect(morning).toHaveLength(10);
    // The first of them was over before the second was asked, although it reported that it began;
    // after it they ran side by side.
    expect(morning.slice(0, 2).map(({ beside }) => beside)).toEqual([0, 0]);
    expect(Math.max(...morning.map(({ beside }) => beside))).toBeGreaterThan(0);
  });

  it("lets the others follow while the first still runs, once it reports the words of a thought", async () => {
    const home = await eveningWith(3);
    await home.parallel(3);
    home.think("The greeting is");
    home.clock.now = RESET + MINUTE;
    await home.drain();
    const [first, second] = home.asked.slice(1);
    expect([first?.beside, second?.beside]).toEqual([0, 1]);
  });

  it("waits on when the agent refuses the first of them again", async () => {
    const home = await eveningWith(3);
    const later = RESET + 2 * HOUR;
    home.limit(CLAUDE, { until: later, says: true });
    home.clock.now = RESET + MINUTE;
    await home.drain();
    expect(home.asked).toHaveLength(2);
    expect((await home.ofs("show", home.first)).out).toContain(
      clockTime(later),
    );
    home.clock.now = later + MINUTE;
    await home.drain();
    expect(home.statuses(home.ids)).toEqual(home.ids.map(() => "waiting_gate"));
  });

  it("holds back no task of another agent and none that runs a command (AC3)", async () => {
    const home = await eveningWith(2);
    const other = await home.create(2, "other-agent");
    const commands = await home.create(2, "commands");
    await home.drain();
    expect(home.statuses(other, "other-agent")).toEqual([
      "waiting_gate",
      "waiting_gate",
    ]);
    expect(home.statuses(commands, "commands")).toEqual([
      "completed",
      "completed",
    ]);
    expect(home.statuses(home.ids)).toEqual(["waiting_retry", "waiting_retry"]);
    expect(home.asked.filter(({ agent }) => agent === CLAUDE)).toHaveLength(1);
  });

  it("lasts until the same time when the runner is stopped and started (AC5)", async () => {
    const home = await eveningWith(3);
    const due = async () =>
      z
        .object({ retryDueAt: z.string() })
        .parse(JSON.parse((await home.ofs("show", home.first, "--json")).out))
        .retryDueAt;
    const before = await due();
    home.clock.now += 3 * HOUR;
    await home.restart();
    await home.drain();
    expect(home.asked).toHaveLength(1);
    expect(await due()).toBe(before);
    home.clock.now = RESET + MINUTE;
    await home.drain();
    expect(home.asked).toHaveLength(4);
  });

  it("is not tried by a task that a person retried before the limit was met", async () => {
    const home = await limitedHome(temp);
    await home.parallel(1);
    const ids = await home.create(2);
    for (const id of ids) {
      await home.ofs("cancel", id);
      const retried = await home.ofs("retry", id, "--no-run");
      expect(retried.code, retried.err).toBe(0);
    }
    home.clock.now += MINUTE;
    home.limit(CLAUDE, { until: RESET, says: true });
    await home.drain();
    expect(home.asked).toHaveLength(1);
    expect(home.statuses(ids)).toEqual(["waiting_retry", "waiting_retry"]);
  });

  it("is tried at once by the task a person retries, and by no other (AC6)", async () => {
    const home = await eveningWith(3);
    home.clock.now += HOUR;
    const retried = await home.ofs("retry", home.first, "--no-run");
    expect(retried.code, retried.err).toBe(0);
    await home.drain();
    // Refused again: one try, no failure, and the wait is what it was.
    expect(home.asked.map(({ taskId }) => taskId)).toEqual([
      home.first,
      home.first,
    ]);
    expect(home.statuses(home.ids)).toEqual(
      home.ids.map(() => "waiting_retry"),
    );

    // The agent takes turns again before its time: the others need not wait for it either.
    home.limit(CLAUDE, { until: 0, says: true });
    await home.ofs("retry", home.first);
    await home.drain();
    expect(home.statuses(home.ids)).toEqual(home.ids.map(() => "waiting_gate"));
  });
});

describe("the windows an agent reports", () => {
  it("are on the record of the turn, and in ofs show --json (AC9)", async () => {
    const limits = [
      {
        id: "plan/seven_day",
        label: "Weekly limit",
        window: "P7D",
        usedPercent: 81,
        resetsAt: new Date(RESET).toISOString(),
      },
    ];
    const home = await limitedHome(temp, { limits });
    const [id = ""] = await home.create(1);
    await home.drain();
    const [turn] = home.storeOf().eventsOf(id, ["turn.completed"]);
    expect(turn?.payload.limits).toEqual(limits);
    const json = await home.ofs("show", id, "--json");
    expect(JSON.parse(json.out)).toMatchObject({
      reportedEffort: [expect.objectContaining({ limits })],
    });
  });
});

describe("what a night at a limit costs ten tasks", () => {
  /** Has the runner look every five minutes for eight hours. */
  async function night(says: boolean) {
    const home = await eveningWith(10, { says });
    const lines = () =>
      home.ids.reduce((sum, id) => sum + home.storeOf().events(id).length, 0);
    const evening = lines();
    while (home.clock.now < RESET - 5 * MINUTE) {
      home.clock.now += 5 * MINUTE;
      await home.drain();
    }
    return {
      tries: home.asked.map(({ at }) => (at - EVENING) / MINUTE),
      lines: lines() - evening,
    };
  }

  it("one try and not a line while they wait, with a known reset", async () => {
    expect(await night(true)).toEqual({ tries: [0], lines: 0 });
  });

  it("a try after a while, more seldom each time, at least once an hour, without one (AC4)", async () => {
    const { tries, lines } = await night(false);
    expect(tries).toEqual([0, 5, 15, 35, 75, 135, 195, 255, 315, 375, 435]);
    // What one try leaves in the log, of the task that tried alone.
    expect(lines / (tries.length - 1)).toBeLessThanOrEqual(8);
  });
});
