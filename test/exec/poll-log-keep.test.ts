/**
 * The lifetime of a poll's record (docs/execution.md, "Poll triggers"): `Store.recordPoll`
 * removes, in the same transaction, the records of the automation that are both older than the
 * kept days and beyond the kept number of polls, and keeps the refusals apart from them. The
 * clock is the store's, injected; no test reads the real clock.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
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

/** A store of a scratch home (or of `dir` again) whose clock is `now`, `NOW` by default. */
function open(now: () => number = () => NOW, dir?: string): Store {
  const home = dir ?? mkdtempSync(join(tmpdir(), "ofs-poll-keep-"));
  if (dir === undefined) dirs.push(home);
  return Store.open(
    { name: "keep-factory", root: join(home, "factory") },
    { env: { OFS_HOME: join(home, "home") }, now },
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

/** An item a poll refused. */
const refused = (key: string, reason: string) => ({ key, reason });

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

  it("keeps the refusals of an automation apart from its records, until the key starts", () => {
    let clock = NOW;
    const store = open(() => clock);
    try {
      const keep = { days: 1, polls: 1 };
      const both = new Map([
        ["x", "r1"],
        ["y", "r1"],
      ]);
      const keys = ["x", "y"];
      store.recordPoll(
        {
          ...poll("a", NOW),
          refused: [...both].map(([key, reason]) => refused(key, reason)),
        },
        { keep, refusals: both },
      );
      // A failed poll gives none: the refusals stay as they were.
      store.recordPoll({ ...poll("a", NOW), result: "failed" }, { keep });
      expect(store.pollRefusals("a", keys)).toEqual(both);
      // Only the keys asked for are read; another automation has none.
      expect(store.pollRefusals("a", ["y", "w"])).toEqual(
        new Map([["y", "r1"]]),
      );
      expect(store.pollRefusals("b", keys)).toEqual(new Map());
      // Left out of the listings for longer than the kept days, `x` keeps its reason.
      clock = NOW + 10 * DAY;
      store.recordPoll(poll("a", clock), {
        keep,
        refusals: new Map([["y", "r2"]]),
      });
      expect(store.polls("a")).toHaveLength(1);
      expect(store.pollRefusals("a", keys)).toEqual(
        new Map([
          ["x", "r1"],
          ["y", "r2"],
        ]),
      );
      // A key that starts is no longer refused.
      store.recordPoll(
        { ...poll("a", clock), started: [{ key: "y", taskId: "t-1" }] },
        { keep, refusals: new Map() },
      );
      expect(store.pollRefusals("a", keys)).toEqual(new Map([["x", "r1"]]));
    } finally {
      store.close();
    }
  });

  it("fills the refusals from the poll records of a store written before they were kept apart", () => {
    const dir = mkdtempSync(join(tmpdir(), "ofs-poll-keep-"));
    dirs.push(dir);
    const keep = { days: 30, polls: 50 };
    const first = open(() => NOW, dir);
    const stateDb = first.paths.stateDb;
    try {
      first.recordPoll(
        {
          ...poll("a", NOW),
          refused: [refused("x", "r1"), refused("z", "r1")],
        },
        { keep },
      );
      first.recordPoll(
        {
          ...poll("a", NOW),
          refused: [refused("x", "r2")],
          started: [{ key: "z", taskId: "t-1" }],
        },
        { keep },
      );
    } finally {
      first.close();
    }
    // The store as a runtime before this table wrote it.
    const db = new DatabaseSync(stateDb);
    db.exec("DROP TABLE trigger_refusals");
    db.close();
    const again = open(() => NOW, dir);
    try {
      expect(again.pollRefusals("a", ["x", "z"])).toEqual(
        new Map([["x", "r2"]]),
      );
    } finally {
      again.close();
    }
  });
});
