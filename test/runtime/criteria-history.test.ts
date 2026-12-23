/**
 * A task's criteria as a list with a history: an id names one criterion for the whole task and
 * is never given to another, an answer with `--criteria <file>` records which items it added and
 * removed (`criteriaOps`), and `criteriaHistory` reads back what happened to each from the log
 * alone. A log written before ids were kept is read as it is.
 */
import { describe, expect, it } from "vitest";
import { criteriaHistory, criteriaInForce } from "../../src/exec/answerer.js";
import { criteriaAfter } from "../../src/exec/criteria.js";
import type { CriterionOp, TaskCriterion } from "../../src/exec/events.js";
import { logOf } from "../review/helpers.js";
import { gateIdFrom } from "./helpers.js";
import { NEW, OLD, rework, shown, waiting } from "./rework-helpers.js";

const STAYS = "Given no name, then the greeting says so.";

const created = (...texts: string[]) => ({
  type: "task.created",
  time: "2026-03-09T09:00:00.000Z",
  payload: { criteria: texts.map((text, i) => ({ id: `AC${i + 1}`, text })) },
});

/** What an answer says of the criteria: the list, and its own account of the changes when it has one. */
interface Carried {
  criteria: TaskCriterion[];
  criteriaOps?: CriterionOp[];
}

/** An answer at gate `ship` that carries `payload` beside who gave it. */
const answered = (time: string, payload: Carried) => ({
  type: "gate.answered",
  time,
  payload: { gate: "ship", by: "human", ...payload },
});

/** A list as a criteria file gives it: positions as ids, which `criteriaAfter` does not keep. */
const given = (...texts: string[]) =>
  texts.map((text, i) => ({ id: `AC${i + 1}`, text }));

describe("a list given whole at a gate", () => {
  it("keeps the id of a text that is in force, and gives a new text the next number", () => {
    const after = criteriaAfter([created(OLD, STAYS)], given(STAYS, NEW));
    expect(after.criteria).toEqual([
      { id: "AC2", text: STAYS },
      { id: "AC3", text: NEW },
    ]);
    expect(after.ops).toEqual([
      { op: "remove", id: "AC1" },
      { op: "add", id: "AC3", text: NEW },
    ]);
  });

  it("never gives an id again, not that of a criterion removed before", () => {
    const first = criteriaAfter([created(OLD)], given(NEW));
    const log = [
      created(OLD),
      answered("2026-03-09T10:00:00.000Z", {
        criteria: first.criteria,
        criteriaOps: first.ops,
      }),
    ];
    // The first text comes back: it is a new criterion, and AC1 stays the removed one.
    expect(criteriaAfter(log, given(OLD)).criteria).toEqual([
      { id: "AC3", text: OLD },
    ]);
  });

  it("pairs equal texts in order, and a changed order alone is no change", () => {
    const twice = criteriaAfter([created(OLD)], given(OLD, OLD));
    expect(twice.criteria.map((c) => c.id)).toEqual(["AC1", "AC2"]);
    expect(twice.ops).toEqual([{ op: "add", id: "AC2", text: OLD }]);
    const turned = criteriaAfter([created(OLD, STAYS)], given(STAYS, OLD));
    expect(turned.criteria.map((c) => c.id)).toEqual(["AC2", "AC1"]);
    expect(turned.ops).toEqual([]);
  });
});

describe("the history of a task's criteria", () => {
  const at = "2026-03-09T10:00:00.000Z";
  const who = { at, by: "human", gate: "ship" };

  it("says of each criterion when it was added, changed and removed, at which gate and by whom", () => {
    const history = criteriaHistory([
      created(OLD, STAYS),
      answered(at, {
        criteria: [
          { id: "AC2", text: "Stays, reworded." },
          { id: "AC3", text: NEW },
        ],
        criteriaOps: [
          { op: "remove", id: "AC1" },
          { op: "change", id: "AC2", text: "Stays, reworded." },
          { op: "add", id: "AC3", text: NEW },
        ],
      }),
    ]);
    const first = { what: "added", at: "2026-03-09T09:00:00.000Z" };
    expect(history).toEqual([
      {
        id: "AC1",
        text: OLD,
        removed: true,
        steps: [
          { ...first, text: OLD },
          { what: "removed", ...who },
        ],
      },
      {
        id: "AC2",
        text: "Stays, reworded.",
        removed: false,
        steps: [
          { ...first, text: STAYS },
          { what: "changed", text: "Stays, reworded.", ...who },
        ],
      },
      {
        id: "AC3",
        text: NEW,
        removed: false,
        steps: [{ what: "added", text: NEW, ...who }],
      },
    ]);
  });

  it("reads a log written before ids were kept as a whole replacement", () => {
    const old = [
      created(OLD),
      answered(at, { criteria: [{ id: "AC1", text: NEW }] }),
    ];
    // That log gives AC1 twice: the first ends as removed, the second is an item of its own.
    expect(criteriaHistory(old)).toMatchObject([
      { id: "AC1", text: OLD, removed: true },
      { id: "AC1", text: NEW, removed: false, steps: [{ what: "added" }] },
    ]);
    expect(criteriaInForce(old).criteria).toEqual([{ id: "AC1", text: NEW }]);
    // The next list given to such a task takes numbers no criterion of it has had.
    expect(criteriaAfter(old, given(OLD)).criteria[0]?.id).toBe("AC2");
  });

  it("goes by the list in force when an answer's own changes do not give it", () => {
    const history = criteriaHistory([
      created(OLD),
      answered(at, {
        criteria: [{ id: "AC2", text: NEW }],
        criteriaOps: [{ op: "add", id: "AC2", text: NEW }],
      }),
    ]);
    expect(history.map((c) => [c.id, c.removed])).toEqual([
      ["AC1", true],
      ["AC2", false],
    ]);
  });
});

describe("ofs answer --criteria and ofs show", () => {
  it("record what the answer changed, and show the history of each criterion", async () => {
    const w = await waiting({ given: [OLD, STAYS] });
    const before = await shown(w);
    expect(before).not.toHaveProperty("criteriaHistory");

    const answer = await w.run(rework(w.gateId, [STAYS, NEW]));
    expect(answer.code, answer.err).toBe(0);
    const log = await logOf(w.home, w.taskId);
    expect(log.find((e) => e.type === "gate.answered")?.payload).toMatchObject({
      criteria: [
        { id: "AC2", text: STAYS },
        { id: "AC3", text: NEW },
      ],
      criteriaOps: [
        { op: "remove", id: "AC1" },
        { op: "add", id: "AC3", text: NEW },
      ],
    });

    const now = await shown(w);
    expect(now.criteria).toEqual([
      { id: "AC2", text: STAYS },
      { id: "AC3", text: NEW },
    ]);
    expect(now["criteriaHistory"]).toMatchObject([
      { id: "AC1", removed: true, steps: [{}, { what: "removed" }] },
      { id: "AC2", removed: false, steps: [{ what: "added" }] },
      {
        id: "AC3",
        removed: false,
        steps: [{ what: "added", gate: "ship", by: "human" }],
      },
    ]);
    const text = (await w.run(["show", w.taskId])).out;
    expect(text).toMatch(
      new RegExp(
        ` {2}criteria changes:\\n {4}AC1 removed at gate ship by human at \\S+Z: ${OLD}\\n {4}AC3 added at gate ship by human at \\S+Z\\n`,
      ),
    );

    // The first text given again is a new criterion: AC1 is not given twice.
    const again = await w.run(rework(gateIdFrom(answer.out), [OLD]));
    expect(again.code, again.err).toBe(0);
    expect((await shown(w)).criteria).toEqual([{ id: "AC4", text: OLD }]);
  });
});
