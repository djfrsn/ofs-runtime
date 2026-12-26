// @module-tag data
/**
 * A long log is read in pages (`Store.rawEvents`), and what is written between two pages is in the
 * indexes of the control room once: with the read after it. `npm run ui-memory` measures what the
 * pages are for.
 */
import { StatementSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NewEvent } from "../../src/exec/events.js";
import { Store } from "../../src/exec/store.js";
import { labelSamples } from "../../src/measure/labels.js";
import { FactoryIndex } from "../../src/ui/server/index-cache.js";
import { NumbersIndex } from "../../src/ui/server/numbers-index.js";
import { SpendIndex } from "../../src/ui/server/spend-index.js";
import { useTempHome } from "../exec/helpers.js";
import { sampleFactory } from "../exec/sample.js";

const ctx = useTempHome();
const TASK = "t-aaaaaa";
/** More than two pages of the log. */
const TURNS = 1203;

let store: Store;
/** The runner's own connection to the same log. */
let writer: Store;

const turns = (count: number): NewEvent[] =>
  Array.from({ length: count }, (_, n) => ({
    type: "turn.completed",
    payload: {
      kind: "stage",
      sessionKey: `${TASK}/foreman`,
      attempt: 1,
      visit: 1,
      prompt: writer.putText(`prompt ${n}`),
      reply: writer.putText(`reply ${n}`),
      toolCalls: 1,
      usage: { costUsd: 1 },
    },
  }));

const write = (count: number) =>
  writer.append(TASK, turns(count), { runId: `${TASK}/root` });

const seqs = (rows: Iterable<{ seq: number }>) =>
  Array.from(rows, ({ seq }) => seq);

const upTo = (last: number, from = 1) =>
  Array.from({ length: last - from + 1 }, (_, n) => from + n);

beforeEach(() => {
  const factory = sampleFactory(ctx.home, "alpha");
  writer = Store.open(factory);
  store = Store.open(factory);
  write(TURNS);
});

describe("a log longer than a page", () => {
  it("is read whole and in order, with at most 500 events in memory at a time", () => {
    const read = vi.spyOn(StatementSync.prototype, "all");
    expect(seqs(store.rawEvents())).toEqual(upTo(TURNS));
    const sizes = read.mock.results.map(({ value }) => value.length);
    read.mockRestore();
    expect(sizes).toEqual([500, 500, 203]);
  });

  it("ends where it ended when the loop began, and the next read goes on from there", () => {
    const seen: number[] = [];
    for (const { seq } of store.rawEvents()) {
      if (seq === 100 || seq === 700) write(1);
      seen.push(seq);
    }
    expect(seen).toEqual(upTo(TURNS));
    expect(seqs(store.rawEvents({ afterSeq: TURNS }))).toEqual([
      TURNS + 1,
      TURNS + 2,
    ]);
  });

  it("gives only the types asked for, from every page, and a list with a limit", () => {
    const [started] = writer.append(
      TASK,
      [
        {
          type: "session.resumed",
          payload: { sessionKey: `${TASK}/foreman`, sessionId: null },
        },
      ],
      { runId: `${TASK}/root` },
    );
    write(1);
    const types = ["session.resumed"];
    expect(seqs(store.rawEvents({ types }))).toEqual([started?.seq]);
    expect(store.rawEvents({ afterSeq: 5, limit: 600 })).toHaveLength(600);
  });

  it("gives the label walk its verdicts, and reads no other event for them", () => {
    const scorer = { slug: "quality", rubricDigest: "d1", passingScore: 0.5 };
    writer.append(
      TASK,
      [
        {
          type: "score.recorded",
          payload: {
            scorer: "Quality",
            ...scorer,
            target: { kind: "task" },
            label: "good",
            score: 1,
            passed: true,
            reason: "it holds",
            validated: false,
            attempts: 1,
          },
        },
      ],
      { runId: `${TASK}/root`, adapter: "claude-code", model: "a-judge" },
    );
    write(1);
    const read = vi.spyOn(StatementSync.prototype, "all");
    const samples = labelSamples(store, scorer);
    const sizes = read.mock.results.map(({ value }) => value.length);
    read.mockRestore();
    expect(samples.map(({ key }) => key)).toEqual([`${TASK}/task`]);
    expect(sizes).toEqual([1]);
  });
});

describe("an index that reads while a task writes (AC3)", () => {
  const all = {
    "the frame's": () => {
      const index = new FactoryIndex(store);
      return { index, count: () => index.turns.length };
    },
    "the numbers'": () => {
      const index = new NumbersIndex(store);
      return { index, count: () => index.tasks.get(TASK)?.cost.usd };
    },
    "the spend's": () => {
      const index = new SpendIndex(store);
      return { index, count: () => index.tasks.get(TASK)?.turns.length };
    },
  };

  it.each(Object.entries(all))(
    "%s has each event once and loses none",
    (_name, make) => {
      const { index, count } = make();
      const read = store.rawEvents.bind(store);
      function* interrupted(options: Parameters<typeof read>[0]) {
        for (const row of read(options)) {
          if (row.seq === 600) write(3);
          yield row;
        }
      }
      const spy = vi
        .spyOn(store, "rawEvents")
        .mockImplementation((options) => [...interrupted(options)]);
      index.refresh();
      expect(count()).toBe(TURNS);
      spy.mockRestore();
      index.refresh();
      index.refresh();
      expect(count()).toBe(TURNS + 3);
    },
  );
});
