/**
 * Loops (docs/improve.md, "Loops that start tasks"): an automation that watches the factory's log
 * starts one task when a problem repeated in enough finished tasks, never two for the same
 * evidence, no more at once than `maxOpen`, and records which loop it is. The clock is fixed and
 * moved by hand, and nothing asks a model.
 */
import { describe, expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { writeAgreement } from "../../src/measure/agreement.js";
import { JUDGE_READS } from "../../src/measure/judge-reads.js";
import { effectiveScorers } from "../../src/measure/scorers.js";
import { refuseTwice } from "../../src/runtime/loop-tasks.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { present, useTemp } from "./helpers.js";
import {
  failedCheck,
  loopFactory,
  loopFile,
  SECRET,
  WATCH,
} from "./loop-kit.js";

const temp = useTemp("file");
const repair = { repair: loopFile() };
const ids = (events: Array<{ id: string }>) => events.map(({ id }) => id);

describe.concurrent("a loop that watches a failed check", () => {
  it("starts one task at the third failure, and none again for the same three (AC1, AC2)", async () => {
    const t = await loopFactory(temp, { automations: repair });
    const first = await t.failed(2);
    expect(await t.look()).toContain("0 items, 0 new; started none");
    expect(t.started()).toEqual([]);

    const second = await t.failed(1);
    // Another check, and a task that has not ended, are no part of it.
    await t.failed(2, "types");
    await t.look();
    const [task, ...more] = t.started();
    expect(more).toEqual([]);
    const { request, taskId, trigger } = present(task, "a started task");
    for (const id of [
      first.taskId,
      second.taskId,
      ...ids(first.events),
      ...ids(second.events),
    ])
      expect(request).toContain(id);
    expect(request).toMatch(/^Find the cause and fix it\.\n\n/);
    expect(request).toContain("`npm run unit` exit 1");
    expect(request).toContain(`  > ${SECRET}`);
    expect(request).not.toContain("npm run types");
    expect(trigger.loop).toBe("self-improvement");
    expect(trigger.evidence).toEqual(
      ids([...first.events, ...second.events]).toSorted(),
    );

    await t.look();
    await t.look(1);
    expect((await t.command("cancel", taskId, "--reason", "no")).code).toBe(0);
    await t.look();
    await t.look(3);
    expect(t.started()).toHaveLength(1);
  });

  it("starts none again for the same three after its task failed (AC2)", async () => {
    const t = await loopFactory(temp, {
      automations: repair,
      // It never writes the file its stage's check asks for.
      rules: [
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done({ summary: "nothing" }),
        },
      ],
    });
    await t.failed(2);
    await t.failed(1);
    await t.look();
    const { taskId } = present(t.started()[0], "a started task");
    expect(t.read((store) => store.getTask(taskId)?.status)).toBe("failed");
    await t.look();
    await t.look(1);
    expect(t.lastPoll("repair")).toMatchObject({ result: "ok", items: 0 });
    expect(t.started()).toHaveLength(1);
  });

  it("starts one more for three new failures, with the new ones alone (AC3)", async () => {
    const t = await loopFactory(temp, { automations: repair });
    const old = [await t.failed(2), await t.failed(1)];
    await t.look();
    await t.failed(2);
    await t.look();
    expect(t.started()).toHaveLength(1);
    await t.failed(1);
    await t.look();
    const [first, second, ...more] = t.started();
    expect(more).toEqual([]);
    expect(second?.trigger.evidence).toHaveLength(3);
    expect(second?.trigger.key).not.toBe(first?.trigger.key);
    for (const { taskId, events } of old)
      for (const id of [taskId, ...ids(events)])
        expect(second?.request).not.toContain(id);
  });

  it("counts neither an unfinished task, nor another stage, nor one before the window", async () => {
    const t = await loopFactory(temp, {
      automations: {
        repair: loopFile(),
        elsewhere: loopFile(WATCH.replace("at: implement", "at: report")),
      },
    });
    await t.failed(2);
    await t.wrote((store) => [failedCheck(store, "unit", 1)]);
    // `ofs start` would run the unfinished task, so only what the watch finds is read.
    const { watchItems } = await import("../../src/runtime/watch-items.js");
    const { readAutomations } = await import("../../src/load/poll.js");
    const runtime = openRuntime({ env: t.env, now: t.now });
    try {
      const prepared = await runtime.prepare(t.factory);
      const { effective, store } = prepared;
      const { polls } = readAutomations(effective.loaded.automations);
      const found = (name: string) =>
        watchItems(
          { effective, paths: store.paths, store },
          name,
          present(polls.find((p) => p.automation === name)?.watch, "a watch"),
        ).length;
      expect(found("repair")).toBe(0);
    } finally {
      await runtime.close();
    }
    await t.failed(1);
    expect(await t.look(15)).toContain("0 items");
    expect(t.lastPoll("elsewhere").items).toBe(0);
    expect(t.started()).toEqual([]);
  });
});

describe.concurrent("a loop with a limit, or switched off", () => {
  it("holds a second problem while its one open task runs, also past the window (AC4)", async () => {
    const t = await loopFactory(temp, {
      automations: { repair: loopFile(`${WATCH}    maxOpen: 1\n`) },
    });
    await t.failed(2);
    await t.failed(1);
    await t.failed(2, "types");
    await t.failed(1, "types");
    const said = await t.look();
    expect(said).toContain("held for a later poll (over maxOpen 1)");
    const [first] = t.started();
    expect(t.started()).toHaveLength(1);
    // The first task waits at its gate. What waits behind it grows older than the 14 days.
    await t.look(10);
    await t.look(10);
    expect(t.started()).toHaveLength(1);
    const cancelled = await t.command(
      "cancel",
      present(first, "the first task").taskId,
      "--reason",
      "done with it",
    );
    expect(cancelled.code, cancelled.err).toBe(0);
    await t.look();
    const [, second, ...more] = t.started();
    expect(more).toEqual([]);
    expect(second?.request).toContain("check failed: types");
  });

  it("keeps the window of what it holds open, and of nothing else", async () => {
    const t = await loopFactory(temp, {
      automations: { repair: loopFile(`${WATCH}    maxOpen: 1\n`) },
    });
    for (const name of ["unit", "types"]) {
      await t.failed(2, name);
      await t.failed(1, name);
    }
    await t.failed(1, "lint");
    await t.look();
    const { held } = t.lastPoll("repair");
    expect(held).toHaveLength(1);
    await t.look(15);
    // With the first one, of more than 14 days ago, these would be three in two tasks.
    await t.failed(2, "lint");
    await t.look();
    expect(t.lastPoll("repair").held).toEqual(held);
  });

  it("starts nothing while its file does not say enabled: true (AC8)", async () => {
    const t = await loopFactory(temp, {
      automations: {
        off: loopFile(WATCH, "enabled: false\n"),
        unsaid: loopFile(WATCH, ""),
      },
    });
    await t.failed(3);
    await t.failed(3);
    await t.look();
    expect(t.started()).toEqual([]);
    expect((await t.command("triggers")).out).toContain(
      "no poll trigger or schedule fires by itself",
    );
  });
});

describe.concurrent("two looks at the same evidence", () => {
  it("make one task: the second finds the events taken as it creates its own", async () => {
    const t = await loopFactory(temp, { automations: repair });
    await t.failed(3);
    await t.failed(1);
    await t.look();
    const [task] = t.started();
    const evidence = present(task?.trigger.evidence, "the evidence");
    t.read((store) => {
      const mine = { taskId: "t-other", evidence: evidence.slice(0, 1) };
      const trigger = { automation: "repair" };
      expect(() => refuseTwice(store, trigger, mine)).toThrow(
        `${task?.taskId} was started for these events meanwhile`,
      );
      // Another automation's evidence is its own.
      refuseTwice(store, { automation: "other" }, mine);
      expect(() =>
        refuseTwice(store, { ...trigger, maxOpen: 0 }, mine),
      ).toThrow("already has 0 open tasks (maxOpen)");
    });
  });
});

describe.concurrent("a loop on the grades of a scorer", () => {
  const SCORER =
    "---\nname: Quality\nstages: [implement]\nlabels:\n  - {value: good, score: 1}\n  - {value: bad, score: 0}\npassingScore: 0.5\nx-improve: true\n---\nIs the change good?\n";
  type Label = "good" | "bad";

  /** A factory whose loop has this `watch`, and what writes grades and the record of its scorer. */
  async function graded(watch: string) {
    const t = await loopFactory(temp, {
      files: { "scorers/quality/scorer.md": SCORER },
      automations: { graded: loopFile(`    watch: ${watch}\n`) },
    });
    const runtime = openRuntime({ env: t.env, now: t.now });
    const { effective, store } = await runtime.prepare(t.factory);
    const scorer = present(effectiveScorers(effective)[0], "the scorer");
    const { paths } = store;
    await runtime.close();
    const judgedBy = (model: string, ...labels: Label[]) =>
      t.wrote(
        () =>
          labels.map((label) => ({
            type: "score.recorded" as const,
            context: { model },
            payload: {
              scorer: "Quality",
              slug: "quality",
              target: { kind: "stage" as const, name: "implement" },
              label,
              score: label === "good" ? 1 : 0,
              passingScore: 0.5,
              passed: label === "good",
              reason: "It repeats the code of the neighbour.",
              validated: false,
              rubricDigest: scorer.rubricDigest,
              attempts: 1,
            },
          })),
        "completed",
      );
    /** A record on `judge-large`, whose person agrees on that many of ten failed tasks. */
    const labelled = (agreed: number) =>
      writeAgreement(paths, {
        schemaVersion: 2,
        scorer: "Quality",
        slug: "quality",
        rubricDigest: scorer.rubricDigest,
        judgeReads: JUDGE_READS,
        passingScore: scorer.passingScore,
        models: [{ model: "judge-large", n: 20 }],
        n: 20,
        failed: { n: 10, agreed },
        passed: { n: 10, agreed: 10 },
        agreement: 1,
        kappa: 1,
        thresholds: scorer.validation,
        validated: true,
        computedAt: "2026-03-04T10:00:00.000Z",
        pairs: [],
        unmatched: [],
      });
    const judged = (...labels: Label[]) => judgedBy("judge-large", ...labels);
    const listed = async () => (await t.command("triggers")).out;
    return { t, judged, judgedBy, labelled, listed };
  }

  it("starts nothing before the scorer is validated, and says why (AC6)", async () => {
    const { t, judged, labelled, listed } = await graded(
      "{ grades: quality, at: implement, min: 2, tasks: 2 }",
    );
    const one = await judged("bad");
    const two = await judged("good", "bad");
    // Judged again and passed: no failure.
    const passed = await judged("bad", "good");
    await t.look();
    expect(t.started()).toEqual([]);
    expect(await listed()).toContain(
      "starts nothing: the scorer quality is not validated: no agreement record",
    );
    // Eighteen of twenty agree, and too few of those on tasks the judge failed.
    labelled(7);
    await t.look();
    expect(t.started()).toEqual([]);
    expect(await listed()).toContain(
      "is not validated: you agree on 7 of 10 tasks the judge failed",
    );

    labelled(10);
    expect(await listed()).not.toContain("starts nothing");
    await t.look();
    const [task, ...more] = t.started();
    expect(more).toEqual([]);
    expect(task?.request).toContain(one.taskId);
    expect(task?.request).toContain(two.taskId);
    expect(task?.request).not.toContain(passed.taskId);
    await t.look();
    expect(t.started()).toHaveLength(1);
  });

  it.each([
    "{ grades: quality, at: implement, min: 2, tasks: 2 }",
    "{ problems: judge-failed, at: implement, min: 2, tasks: 2 }",
  ])(
    "counts no grade of a model the record does not have: %s",
    async (watch) => {
      const { t, judged, judgedBy, labelled, listed } = await graded(watch);
      labelled(10);
      const other = await judgedBy("judge-small", "bad");
      const one = await judged("bad");
      await t.look();
      expect(t.started()).toEqual([]);
      const two = await judged("bad");
      await t.look();
      const [task, ...more] = t.started();
      expect(more).toEqual([]);
      expect(task?.request).toContain(one.taskId);
      expect(task?.request).toContain(two.taskId);
      expect(task?.request).not.toContain(other.taskId);

      // Its newest verdict is another model's: the scorer is not validated any more.
      await judged("bad");
      await judged("bad");
      await judgedBy("judge-small", "good");
      await t.look();
      expect(t.started()).toHaveLength(1);
      if (watch.includes("grades"))
        expect(await listed()).toContain(
          "starts nothing: the scorer quality is not validated: the judge's model changed",
        );
    },
  );
});

describe.concurrent("an automation that says which loop it is", () => {
  it("is named by ofs triggers, ofs show and ofs log; one that says nothing is not (AC7)", async () => {
    const plain = loopFile().replace("  loop: self-improvement\n", "");
    const t = await loopFactory(temp, { automations: { ...repair, plain } });
    await t.failed(2);
    await t.failed(1);
    await t.look();
    const lines = (await t.command("triggers")).out.trim().split("\n");
    expect(lines.map((line) => line.includes("self-improvement loop"))).toEqual(
      [false, true],
    );
    expect(lines[1]).toContain(
      "watch: check-failed at implement, 3 in 2 tasks within 14 days; maxItems 20",
    );
    const one = await t.command("triggers", "repair");
    expect(one.out).toContain("self-improvement loop");
    for (const { taskId, trigger } of t.started()) {
      const looped = trigger.automation === "repair";
      const named = `automation ${trigger.automation}${looped ? " (self-improvement loop)" : ""}, item`;
      expect((await t.command("show", taskId)).out).toContain(named);
      expect((await t.command("log", taskId)).out).toContain(
        looped ? "repair (self-improvement loop), " : "automation plain, ",
      );
    }
    expect(t.started()).toHaveLength(2);
  });
});
