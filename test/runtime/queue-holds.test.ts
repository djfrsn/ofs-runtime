// @module-tag ordinary
/**
 * The runner starts no queued task that would only wait at a usage limit or fail like the last two
 * (docs/queue.md, "When starting does not help"): the runner's loop over a scratch home, on a clock
 * of the test's own.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { HarnessError } from "../../src/harness/errors.js";
import type { QueueView } from "../../src/queue/view.js";
import { useTemp } from "./helpers.js";
import { EVENING, HOUR, limitedHome, MINUTE } from "./limit-kit.js";

const temp = useTemp();
const CLAUDE = "claude-code";
const RESET = EVENING + 8 * HOUR;

async function queued(keys: readonly string[], factory = "limited") {
  const home = await limitedHome(temp);
  const queue = async (...args: string[]) => {
    const { code, out, err } = await home.ofs(
      "queue",
      ...args,
      "--factory",
      factory,
    );
    expect(code, err).toBe(0);
    return out;
  };
  const criteria = join(temp("criteria"), "c.md");
  writeFileSync(criteria, "- It is there\n");
  for (const key of keys)
    await queue(
      "add",
      key,
      "--title",
      key,
      "--request",
      `Do ${key}`,
      "--criteria",
      criteria,
    );
  const list = async (): Promise<QueueView> =>
    JSON.parse(await queue("list", "--json"));
  const states = async () => (await list()).tasks.map(({ state }) => state);
  /** Reads the queue in words until it says so. */
  const says = async (what: RegExp): Promise<string> => {
    for (;;) {
      const text = await queue("list");
      if (what.test(text)) return text;
      // The runner is in this process: it gets its turn.
      await new Promise((next) => setTimeout(next, 5));
    }
  };
  return { ...home, queue, list, states, says };
}

it("AC1: one task waits at the limit, the others stay queued and say so, and all go on after it", async () => {
  const home = await queued(["X-a", "X-b", "X-c"]);
  await home.parallel(1);
  home.limit(CLAUDE, { until: RESET, says: true });
  const end = home.runner();
  const text = await home.says(/X-c .*usage limit/);
  for (const key of ["X-b", "X-c"])
    expect(text).toMatch(
      new RegExp(
        `^  ${key}  ${key}  \\(it waits for a usage limit: claude-code has reached its weekly limit until `,
        "m",
      ),
    );
  await home.parallel(3);
  await end();
  await home.drain();
  expect(await home.states()).toEqual(["started", "queued", "queued"]);
  expect(home.asked).toHaveLength(1);

  home.clock.now = RESET + MINUTE;
  await home.drain();
  expect(await home.states()).toEqual(["started", "started", "started"]);
  const all = (await home.list()).tasks.map(({ taskId }) => taskId ?? "");
  expect(home.statuses(all)).toEqual(all.map(() => "waiting_gate"));
});

it("AC1: at a limit known before, one is started however many slots are free, and tries when it is time", async () => {
  const home = await queued(["X-a", "X-b", "X-c"]);
  home.limit(CLAUDE, { until: RESET, says: true });
  const [first = ""] = await home.create(1);
  await home.queue("pause");
  await home.drain();
  await home.ofs("cancel", first);
  await home.queue("resume");
  await home.parallel(3);
  await home.drain();
  expect(await home.states()).toEqual(["started", "queued", "queued"]);
  // Its limit goes on: the one that waits tries, and brings nobody along.
  home.limit(CLAUDE, { until: RESET + HOUR, says: true });
  home.clock.now = RESET + MINUTE;
  await home.drain();
  expect(await home.states()).toEqual(["started", "queued", "queued"]);
  expect(home.asked).toHaveLength(2);
});

it("AC1: a limit of an agent that the factory does not use holds nothing back", async () => {
  const home = await queued(["X-a", "X-b"], "other-agent");
  home.limit(CLAUDE, { until: RESET, says: true });
  await home.create(1);
  await home.drain();
  expect(home.storeOf().agentLimits.standing(CLAUDE)).toBeDefined();
  expect(await home.states()).toEqual(["started", "started"]);
});

it("AC2: after two whose runs stop with an error nothing more starts, and the queue says so until it is resumed", async () => {
  const home = await queued(["X-a", "X-b", "X-c", "X-d"]);
  await home.parallel(1);
  const error = new HarnessError("protocol", CLAUDE, "it is not signed in");
  home.limit(CLAUDE, { until: RESET, says: true, error });
  await home.drain();
  expect(await home.states()).toEqual([
    "started",
    "started",
    "queued",
    "queued",
  ]);
  const text = await home.queue("list");
  expect(text).toMatch(/^queue of limited, version \d+, paused$/m);
  expect(text).toMatch(
    /^stopped by itself: the last 2 tasks it started failed or could not go on within 10 minutes of their start: X-a as t-\w+ \(.*not signed in.*\) and X-b as /m,
  );
  expect(text).toContain("next: X-c: the queue stopped by itself: ");

  // Another runner starts nothing either.
  await home.restart();
  await home.drain();
  expect((await home.states()).slice(2)).toEqual(["queued", "queued"]);

  home.limit(CLAUDE, { until: 0, says: true });
  home.clock.now += MINUTE;
  await home.queue("resume");
  await home.drain();
  expect(await home.states()).toEqual(Array(4).fill("started"));
  expect(await home.queue("list")).not.toContain("stopped by itself");
});
