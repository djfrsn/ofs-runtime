/** The shared record of the agents at a usage limit (`src/exec/agent-limits.ts`), on a clock of its own. */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { AgentLimits } from "../../src/exec/agent-limits.js";
import { AgentLimit } from "../../src/model/agent-limit.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = Date.parse("2026-12-23T22:00:00Z");
const AGENT = "claude-code";
const unknown = new AgentLimit("usage limit");
const until = (at: number) => new AgentLimit("weekly limit", at);

const clock = { now: START };
let folder = "";
let open: AgentLimits[] = [];

function limitsAt(readOnly = false): AgentLimits {
  const file = join(folder, "home", "runtime.db");
  const limits = new AgentLimits(file, { now: () => clock.now, readOnly });
  open.push(limits);
  return limits;
}

beforeEach(() => {
  clock.now = START;
  folder = mkdtempSync(join(tmpdir(), "ofs-limits-"));
});
afterEach(() => {
  for (const limits of open) limits.close();
  open = [];
  rmSync(folder, { recursive: true, force: true });
});

it("makes nothing by being read", () => {
  for (const limits of [limitsAt(), limitsAt(true)]) {
    expect(limits.standing(AGENT)).toBeUndefined();
    expect(limits.look(AGENT, "t-1")).toBe("free");
    limits.over(AGENT);
  }
  expect(existsSync(join(folder, "home"))).toBe(false);
});

it("lets one task of two processes try, and all of them once the limit is over", () => {
  const [one, other] = [limitsAt(), limitsAt()];
  one.reached(AGENT, until(START + MINUTE), "t-1");
  expect(other.take(AGENT, "t-2")).toBe("wait");
  expect(other.take("codex", "t-2")).toBe("free");
  clock.now += 2 * MINUTE;
  expect(other.take(AGENT, "t-2")).toBe("try");
  expect(other.take(AGENT, "t-2")).toBe("try");
  expect(one.take(AGENT, "t-1")).toBe("wait");
  other.over(AGENT);
  expect(one.take(AGENT, "t-1")).toBe("free");
});

it("gives the try to another task when it ended without an answer, or was heard of no more", () => {
  const limits = limitsAt();
  limits.reached(AGENT, until(START + MINUTE), "t-1");
  clock.now += 2 * MINUTE;
  expect(limits.take(AGENT, "t-1")).toBe("try");
  limits.release(AGENT, "t-2");
  expect(limits.look(AGENT, "t-2")).toBe("wait");
  limits.release(AGENT, "t-1");
  expect(limits.take(AGENT, "t-2")).toBe("try");
  expect(limits.standing(AGENT)?.trying).toBe(true);
  // The runner of t-2 died.
  clock.now += 11 * MINUTE;
  expect(limits.standing(AGENT)?.trying).toBe(false);
  expect(limits.take(AGENT, "t-3")).toBe("try");
});

it("waits longer after each try without a stated time, up to an hour", () => {
  const limits = limitsAt();
  const waits: number[] = [];
  for (let tried = 0; tried < 7; tried += 1) {
    limits.take(AGENT, "t-1");
    const { dueAt } = limits.reached(AGENT, unknown, "t-1");
    waits.push((dueAt - clock.now) / MINUTE);
    clock.now = dueAt;
  }
  expect(waits).toEqual([5, 10, 20, 40, 60, 60, 60]);
});

it("is not put off by a turn that was under way when the limit was met", () => {
  const limits = limitsAt();
  const first = limits.reached(AGENT, unknown, "t-1");
  clock.now += MINUTE;
  expect(limits.reached(AGENT, unknown, "t-2")).toEqual(first);
  // It says more than the first: that counts.
  expect(limits.reached(AGENT, until(START + DAY), "t-3").resetsAt).toBe(
    START + DAY,
  );
  expect(limits.reached(AGENT, unknown, "t-4").resetsAt).toBe(START + DAY);
});

it.each([
  ["in the past", START - DAY],
  ["further off than any limit", START + 60 * DAY],
])("does not believe a reset %s", (_when, at) => {
  const wait = limitsAt().reached(AGENT, until(at), "t-1");
  expect(wait.resetsAt).toBeUndefined();
  expect(wait.dueAt).toBe(START + 5 * MINUTE);
});
