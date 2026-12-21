/**
 * The lifetime of a poll's record (docs/execution.md, "Poll triggers"): `Store.recordPoll`
 * removes, in the same transaction, the records of the automation that are both older than the
 * kept days and beyond the kept number of polls, and keeps the refusals apart from them. The
 * clock is the store's, injected; no test reads the real clock.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { PollRecord } from "../../src/exec/poll-types.js";
import { Store } from "../../src/exec/store.js";
import { defaultConfig } from "../../src/registry/config.js";

const DAY = 86_400_000;
const NOW = Date.parse("2026-06-01T00:00:00Z");

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A store of a scratch home whose clock is `NOW`. */
function open(): Store {
  const dir = mkdtempSync(join(tmpdir(), "ofs-poll-keep-"));
  dirs.push(dir);
  return Store.open(
    { name: "keep-factory", root: join(dir, "factory") },
    { env: { OFS_HOME: join(dir, "home") }, now: () => NOW },
  );
}

/** A poll of `automation` that started at `at`, listing nothing. */
function poll(automation: string, at: number): PollRecord {
  return {
    automation,
    at: new Date(at).toISOString(),
    result: "ok",
    exitCode: 0,
    items: 0,
    new: 0,
    started: [],
    held: [],
    refused: [],
  };
}

const times = (store: Store, automation: string) =>
  store.polls(automation).map((p) => Date.parse(p.at));

describe("poll log: what recording a poll removes", () => {
  it("removes the records both older than the kept days and beyond the kept polls, and no other", () => {
    const store = open();
    try {
      const keep = { days: 30, polls: 3 };
      const old = [100, 90, 80].map((d) => NOW - d * DAY);
      const recent = [20, 10, 5].map((d) => NOW - d * DAY);
      for (const at of [...old, ...recent])
        store.recordPoll(poll("a", at), { keep });
      // Another automation's old records are not its to remove.
      store.recordPoll(poll("b", NOW - 200 * DAY), { keep });
      store.recordPoll(poll("a", NOW), { keep });
      // Recent ones beyond the last three stay; old ones beyond them are gone.
      expect(times(store, "a")).toEqual([...recent, NOW]);
      expect(times(store, "b")).toEqual([NOW - 200 * DAY]);
      expect(store.lastPollAt("a")).toBe(NOW);
    } finally {
      store.close();
    }
  });

  it("keeps the last 50 polls of an automation that polls rarely, whatever their age, by default", () => {
    const store = open();
    try {
      const ats = Array.from({ length: 60 }, (_, i) => NOW - (400 - i) * DAY);
      // The machine config's defaults, as the scheduler passes them.
      const { keepDays: days, keepPolls: polls } = defaultConfig().triggers;
      for (const at of ats)
        store.recordPoll(poll("rare", at), { keep: { days, polls } });
      expect(times(store, "rare")).toEqual(ats.slice(-50));
    } finally {
      store.close();
    }
  });

  it("keeps the refusals of an automation apart from its records, and replaces them only when given", () => {
    const store = open();
    try {
      const keep = { days: 1, polls: 1 };
      store.recordPoll(
        { ...poll("a", NOW - 10 * DAY), refused: [{ key: "x", reason: "r1" }] },
        { keep, refusals: new Map([["x", "r1"]]) },
      );
      // A failed poll gives none: the refusals stay as they were.
      store.recordPoll(
        { ...poll("a", NOW - 5 * DAY), result: "failed" },
        { keep },
      );
      store.recordPoll(poll("a", NOW), {
        keep,
        refusals: new Map([["x", "r1"]]),
      });
      expect(store.polls("a").flatMap((p) => p.refused)).toEqual([]);
      expect(store.pollRefusals("a")).toEqual(new Map([["x", "r1"]]));
      expect(store.pollRefusals("b")).toEqual(new Map());
      store.recordPoll(poll("a", NOW), { keep, refusals: new Map() });
      expect(store.pollRefusals("a")).toEqual(new Map());
    } finally {
      store.close();
    }
  });
});
