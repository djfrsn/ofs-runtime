// @module-tag protection
/**
 * The fact `starter` of a task the queue started (`factory/ship/planned.mjs`; docs/delivery.md, "What
 * lands without an answer"), on made-up histories of its entry. The other facts are in
 * `ship-facts.test.ts`, and a queue that is written and started in `test/runtime/own-factory-ship.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { factsOf, type LogEvent } from "../../factory/ship/facts.mjs";
import type { PlanActor, PlanChange } from "../../factory/ship/planned.mjs";
import type { Json } from "../../src/model/types.js";

const PERSON = { kind: "person" };
const RUNTIME = { kind: "runtime" };
const DELEGATE = { kind: "delegate" };
const SESSION = { kind: "agent" };
const OF_TASK = { kind: "agent", ofTask: true };
const BY_A_TASK =
  "another task planned it: an agent of a task wrote or last changed its entry in the queue";
const UNSAID =
  "the queue started it, and the queue's history does not say who wrote its entry";
type Values = Record<string, Json>;

/** A change of the entry X-a from the fields `old` to the fields `now`. */
const change = (
  actor: PlanActor,
  kind: string,
  now: Values,
  old: Values = {},
): PlanChange => ({
  actor,
  kind,
  diffs: Object.entries(now).map(([field, value]) => ({
    thing: "task:X-a",
    field,
    old: old[field] ?? null,
    new: value,
  })),
});
/** A change that puts X-a into the list of a lane. */
const placed = (actor: PlanActor, kind: string): PlanChange => ({
  actor,
  kind,
  diffs: [
    { thing: "lane:l-1", field: "tasks", old: ["X-b"], new: ["X-b", "X-a"] },
  ],
});
const ENTRY = { title: "A", request: "Do it.", criteria: ["It works."] };
const add = (actor: PlanActor) => change(actor, "add", ENTRY);
const started = change(RUNTIME, "started", {
  state: "started",
  taskId: "t-ship01",
});

/** Why the fact does not hold with this history of the entry; undefined when it does. */
function starter(
  history: PlanChange[] | undefined,
  created: LogEvent["payload"] = {},
  marked = "stage.started",
) {
  const time = "2026-03-30T00:00:00Z";
  const log: LogEvent[] = [
    { type: "task.created", time, payload: { actor: RUNTIME, ...created } },
    { type: "queue.started", time, payload: { key: "X-a" } },
    { type: marked, time, payload: {} },
  ];
  const delivered = {
    head: "a".repeat(40),
    clean: true,
    files: ["src/a.ts"],
    guarded: [],
    weaker: [],
  };
  const { facts } = factsOf(log, delivered, { id: "t-ship01", history });
  const found = facts.find(({ fact }) => fact === "starter");
  expect(found?.holds).toBe(found?.why === undefined);
  return found?.why;
}

describe("the starter of a task the queue started", () => {
  it("AC1: holds for an entry a person wrote", () => {
    expect(starter([add(PERSON), started])).toBeUndefined();
  });

  it("AC2: holds for an entry a delegate wrote", () => {
    expect(starter([add(DELEGATE), started])).toBeUndefined();
  });

  it("AC2: holds for an entry a coding agent's session outside any task wrote", () => {
    expect(starter([add(SESSION), started])).toBeUndefined();
  });

  it("AC3: fails for an entry an agent of a task wrote, changed or planned", () => {
    const again = { request: "Do more." };
    const set = (actor: PlanActor, now: Values) =>
      change(actor, "set", now, ENTRY);
    const says = (...history: PlanChange[]) => starter([...history, started]);
    expect(says(add(OF_TASK))).toBe(BY_A_TASK);
    // A command of a task runs under the person's name.
    expect(says(add({ kind: "person", ofTask: true }))).toBe(BY_A_TASK);
    expect(says(add(PERSON), set(OF_TASK, again))).toBe(BY_A_TASK);
    expect(says(add(PERSON), set(OF_TASK, { after: [] }))).toBe(BY_A_TASK);
    // The criteria are still the task's.
    expect(says(add(OF_TASK), set(PERSON, again))).toBe(BY_A_TASK);
    // It took an entry out of the Backlog, or committed the draft.
    expect(says(add(PERSON), placed(OF_TASK, "move"))).toBe(BY_A_TASK);
    // A person who brings its text back has not written it.
    const gone = change(
      PERSON,
      "discard-draft",
      { title: null, request: null, criteria: null },
      ENTRY,
    );
    expect(says(add(OF_TASK), gone, change(PERSON, "undo", ENTRY))).toBe(
      BY_A_TASK,
    );
  });

  it("AC3: goes by who attached and who detached each document", () => {
    const [notes, design, plan] = ["notes", "design", "plan"].map((name) => ({
      name: `${name}.md`,
      sha256: `${name}-1`,
    }));
    const newer = { name: "notes.md", sha256: "notes-2" };
    type Documents = (typeof newer | undefined)[];
    /** Each step is who made the list so; a person adds the entry and changes its title at the end. */
    const says = (...steps: [PlanActor, Documents][]) => {
      let old: Json = null;
      const edits = steps.map(([actor, documents]) => {
        const list = documents.flatMap((one) => one ?? []);
        const now: Json = list.length === 0 ? null : list;
        const edit = change(
          actor,
          "set",
          { documents: now },
          { documents: old },
        );
        old = now;
        return edit;
      });
      const title = change(PERSON, "set", { title: "B" }, ENTRY);
      return starter([add(PERSON), ...edits, title, started]);
    };
    // A person attached another one, or detached another one, beside the one of a task.
    expect(says([OF_TASK, [notes]], [PERSON, [notes, design]])).toBe(BY_A_TASK);
    expect(
      says([PERSON, [design]], [OF_TASK, [design, notes]], [PERSON, [notes]]),
    ).toBe(BY_A_TASK);
    // A task took one away.
    expect(says([PERSON, [design]], [OF_TASK, []])).toBe(BY_A_TASK);
    expect(
      says(
        [PERSON, [design, plan]],
        [OF_TASK, [plan]],
        [PERSON, [plan, notes]],
      ),
    ).toBe(BY_A_TASK);
    // Nothing of the task's is left: a person detached it, or gave the document anew.
    expect(says([OF_TASK, [notes]], [PERSON, []])).toBeUndefined();
    expect(says([OF_TASK, [notes]], [PERSON, [newer]])).toBeUndefined();
    expect(says([PERSON, [notes]], [SESSION, [notes, design]])).toBeUndefined();
  });

  it("goes by who wrote what the task was given, and not by what came after its start", () => {
    const rewritten = { title: "B", request: "Do B.", criteria: ["B works."] };
    const all = change(PERSON, "set", rewritten, ENTRY);
    expect(starter([add(OF_TASK), all, started])).toBeUndefined();
    // An entry of the same key from before, which is gone.
    const gone = change(
      PERSON,
      "discard-draft",
      { title: null, request: null, criteria: null },
      ENTRY,
    );
    const anew = change(PERSON, "add", rewritten);
    expect(starter([add(OF_TASK), gone, anew, started])).toBeUndefined();
    expect(
      starter([add(PERSON), started, change(OF_TASK, "set", { note: "x" })]),
    ).toBeUndefined();
  });

  it("fails when the history cannot say who wrote it", () => {
    for (const history of [
      undefined,
      [],
      [started],
      // Not of this task's start.
      [add(PERSON)],
      [placed(PERSON, "move"), started],
      [add({ kind: "somebody" }), started],
    ])
      expect(starter(history)).toBe(UNSAID);
  });

  it("AC4: still fails for an automation, a proposal and complaints, whoever wrote an entry", () => {
    const history = [add(PERSON), started];
    const trigger = { automation: "issues" };
    expect(starter(history, { trigger })).toBe(
      "the automation issues started it",
    );
    expect(starter(history, {}, "task.from_proposal")).toBe(
      "a proposal started it",
    );
    expect(starter(history, {}, "complaint.fix_started")).toBe(
      "it was started for complaints",
    );
  });
});
