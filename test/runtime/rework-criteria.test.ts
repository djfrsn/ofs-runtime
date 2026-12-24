/**
 * New acceptance criteria given with a rework (`ofs answer <gate> <choice> --criteria <file>`,
 * docs/cli.md): what is recorded, what the implementer and the reviewer are then told, what is
 * refused with nothing logged, and a task answered without the flag, which is as it always was.
 */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { criteriaInForce } from "../../src/exec/answerer.js";
import { reply } from "../../src/exec/fake-agent.js";
import { updateConfig } from "../../src/registry/config.js";
import { logOf } from "../review/helpers.js";
import { BESIDE } from "../helpers/beside.js";
import { gateIdFrom, personEnv, present } from "./helpers.js";
import {
  criteriaFile,
  NEW,
  NEWER,
  OLD,
  refused,
  rework,
  REWORK,
  SHIP,
  SHIP_ASKS,
  shown,
  temp,
  waiting,
} from "./rework-helpers.js";

describe("a rework with --criteria", BESIDE, () => {
  it("records them with who answered, and tells the implementer and the reviewer the new ones", async () => {
    const w = await waiting();
    const answer = await w.run(
      rework(w.gateId, [NEW, "Second."], "--text", REWORK),
    );
    expect(answer.code, answer.err).toBe(0);

    const log = await logOf(w.home, w.taskId);
    const criteria = [
      { id: "AC2", text: NEW },
      { id: "AC3", text: "Second." },
    ];
    const at = log.findIndex((e) => e.type === "gate.answered");
    expect(log[at]?.payload).toMatchObject({
      choice: "rework",
      text: REWORK,
      by: "human",
      criteria,
    });
    // The criteria in force at any point are read from the log up to that point.
    expect(criteriaInForce(log.slice(0, at)).criteria).toEqual([
      { id: "AC1", text: OLD },
    ]);
    expect(criteriaInForce(log.slice(0, at + 1)).criteria).toEqual(criteria);

    const implement = present(w.prompts("implement")[1], "the rework's prompt");
    expect(implement).toContain(REWORK);
    expect(implement).toContain(`- \`AC2\` ${NEW}\n- \`AC3\` Second.`);
    expect(implement).toMatch(
      /The criteria were changed at gate ship by human at \d{4}-.*Z; these replace every one given before\. The change is done/,
    );
    expect(implement).not.toContain(OLD);

    const review = present(w.prompts("review")[1], "the second review");
    expect(review).toContain(`- \`AC2\` ${NEW}\n- \`AC3\` Second.`);
    expect(review).toMatch(
      /The criteria were changed at gate ship by human at \d{4}-.*Z\. Since the last review: `AC1` removed; `AC2` added; `AC3` added\./,
    );
    expect(review).not.toContain(OLD);
    expect(review).not.toContain("Given with the task's request:");
    // What the first review answered was about the old AC1, and the brief says so.
    expect(review).toContain(
      "approved, 0 finding(s); made against criteria replaced since",
    );

    const now = await shown(w);
    expect(now.criteria).toEqual(criteria);
    expect(now.criteriaChange).toMatchObject({ gate: "ship", by: "human" });
    expect((await w.run(["show", w.taskId])).out).toMatch(
      / {2}acceptance criteria \(changed at gate ship by human at .*Z\):\n {4}AC2: /,
    );
    expect((await w.run(["log", w.taskId])).out).toContain(
      "acceptance criteria replaced (2)",
    );
    const verified = await w.run(["verify", w.taskId]);
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("a second one replaces the first, and a delegate that may answer rework may give them", async () => {
    const w = await waiting();
    const first = await w.run(rework(w.gateId, [NEW]));
    expect(first.code, first.err).toBe(0);
    updateConfig(personEnv({ OFS_HOME: w.home }), (config) => {
      config.delegates = {
        "foreman-bot": {
          gates: [
            { factory: "review-test", gate: "ship", answers: ["rework"] },
          ],
        },
      };
    });
    const second = await w.run(
      rework(gateIdFrom(first.out), [NEWER], "--as", "foreman-bot"),
      { CLAUDECODE: "1" },
    );
    expect(second.code, second.err).toBe(0);

    const now = await shown(w);
    // An id is never given twice in a task: the third criterion it has had is AC3.
    expect(now.criteria).toEqual([{ id: "AC3", text: NEWER }]);
    expect(now.criteriaChange?.by).toBe("foreman-bot (delegate)");
    for (const stage of ["implement", "review"]) {
      const prompt = w.prompts(stage)[2];
      expect(prompt).toContain(`- \`AC3\` ${NEWER}`);
      expect(prompt).toContain("by foreman-bot (delegate) at ");
      expect(prompt).not.toContain(NEW);
    }
  });

  it("gives criteria to a task that was started without any", async () => {
    const w = await waiting({ given: [] });
    const answer = await w.run(rework(w.gateId, [NEW]));
    expect(answer.code, answer.err).toBe(0);
    expect(w.prompts("review")[1]).toContain(`- \`AC1\` ${NEW}`);
  });
});

describe("--criteria refused, with nothing logged", BESIDE, () => {
  it("with a choice that does not send the task back, and with none", async () => {
    const w = await waiting();
    const file = criteriaFile(NEW);
    await refused(
      w,
      ["ship", "--criteria", file],
      `criteria can be given only with a choice that sends the task back to work, and the choice "ship" at gate ${w.gateId} (ship) does not: only rework does`,
    );
    await refused(
      w,
      ["--text", "hm", "--criteria", file],
      "an answer without a choice",
    );
    // The gate is still open: the right answer is accepted afterwards.
    const right = await w.run(rework(w.gateId, [NEW], "--no-run"));
    expect(right.code, right.err).toBe(0);
  });

  it("with a file that is missing or not valid", async () => {
    const w = await waiting();
    await refused(
      w,
      ["rework", "--criteria", "nowhere.txt"],
      "error: --criteria nowhere.txt: no such file",
    );
    const empty = join(temp("criteria"), "empty.txt");
    writeFileSync(empty, "# Only a heading\n");
    await refused(
      w,
      ["rework", "--criteria", empty],
      `error: --criteria ${empty} holds no criterion`,
    );
  });

  it("at a visit-limit gate", async () => {
    const w = await waiting({
      implement: {
        maxVisits: 1,
        atVisitLimit: { gate: true, accept: "review" },
      },
      reject: 1,
    });
    for (const choice of ["again", "accept"])
      await refused(
        w,
        [choice, "--criteria", criteriaFile(NEW)],
        "it is the gate at a stage's visit limit",
      );
  });

  it("at a gate the worker asked for in the middle of its work", async () => {
    const w = await waiting({ extra: [SHIP_ASKS] });
    await refused(
      w,
      ["rework", "--criteria", criteriaFile(NEW)],
      "asked for it in the middle of its work",
    );
  });

  it("when the runtime holds no copy of the factory the task runs under", async () => {
    const w = await waiting();
    const task = await shown(w);
    const state = join(w.home, "factories", task.factory.id);
    rmSync(join(state, "blobs", task.factoryDigest));
    await refused(
      w,
      ["rework", "--criteria", criteriaFile(NEW)],
      "the runtime holds no copy of the factory this task runs under",
    );
  });

  it("at a gate after which a worker chooses the edge", async () => {
    const w = await waiting({
      ship: {
        ...SHIP,
        to: [
          { stage: "implement", when: "Answered rework." },
          { stage: "end", when: "Answered ship." },
        ],
      },
    });
    await refused(
      w,
      ["rework", "--criteria", criteriaFile(NEW)],
      "no declared answer of this gate does, by an edge the runtime follows itself",
    );
  });
});

/** An edge the runtime follows when gate `ship` was answered with `choice`. */
const edge = (stage: string, choice: string) => ({
  stage,
  when: `Answered ${choice}.`,
  "x-ofs": { when: { gate: "ship", equals: choice } },
});
/** The part of a refusal that names the stage the choice leads to. */
const ahead = (stage: string) =>
  `does not (it leads to stage ${stage}, which comes after stage ship in this task, and only a stage the task entered no later than the gate's own counts as back, unless the factory declares the answer in the gate's x-ofs.rework)`;

describe("an edge into a stage that comes after the gate's own", BESIDE, () => {
  it("takes no criteria on its first use or a later one, and the refusal names the stage and the key that says otherwise", async () => {
    // `rework` goes to `fix` and `ship` to `deliver`: the task enters each only from this gate.
    const next = {
      worker: "implementer",
      prompt: "Go on.",
      outputs: "A note.",
    };
    const w = await waiting({
      ship: { ...SHIP, to: [edge("fix", "rework"), edge("deliver", "ship")] },
      stages: {
        fix: { ...next, to: "review" },
        deliver: { ...next, to: "end" },
      },
      extra: [
        { kind: "stage", stage: "fix", reply: reply.done({ note: "x" }) },
      ],
    });
    const file = criteriaFile(NEW);
    const none = "no declared answer of this gate does";
    await refused(
      w,
      ["rework", "--criteria", file],
      `${ahead("fix")}: ${none}`,
    );
    const plain = await w.run(["answer", w.gateId, "rework", "--text", REWORK]);
    expect(plain.code, plain.err).toBe(0);
    w.gateId = gateIdFrom(plain.out);
    // The task has been in `fix` now, and the log still cannot tell it from a next step that
    // is taken once more (a landing tried again): undeclared, neither is back
    // (D-real-data-faults-1).
    await refused(
      w,
      ["rework", "--criteria", file],
      `${ahead("fix")}: ${none}`,
    );
    await refused(
      w,
      ["ship", "--criteria", file],
      `${ahead("deliver")}: ${none}`,
    );
    const again = await w.run(["answer", w.gateId, "rework", "--text", REWORK]);
    expect(again.code, again.err).toBe(0);
    expect((await w.run(["log", w.taskId])).out).not.toContain("[kickback]");
  });
});

describe(
  "an answer the gate declares as a rework (x-ofs.rework)",
  BESIDE,
  () => {
    it("takes criteria into a stage the task has not been in, and its edge is a kickback", async () => {
      const next = {
        worker: "implementer",
        prompt: "Go on.",
        outputs: "A note.",
      };
      const gate = {
        prompt: "Ship it?",
        outputs: "ship or rework",
        "x-ofs": { answers: ["ship", "rework"], rework: ["rework"] },
      };
      const w = await waiting({
        ship: {
          gates: { ship: gate },
          to: [edge("fix", "rework"), edge("deliver", "ship")],
        },
        stages: {
          fix: { ...next, to: "review" },
          deliver: { ...next, to: "end" },
        },
        extra: [
          { kind: "stage", stage: "fix", reply: reply.done({ note: "x" }) },
        ],
      });
      // The declaration is of one answer: the other still leads forward and takes none.
      await refused(
        w,
        ["ship", "--criteria", criteriaFile(NEW)],
        `${ahead("deliver")}: only rework does`,
      );
      const first = await w.run(rework(w.gateId, [NEW]));
      expect(first.code, first.err).toBe(0);
      expect(w.prompts("fix")[0]).toContain(`- \`AC2\` ${NEW}`);
      expect((await w.run(["log", w.taskId])).out).toMatch(
        /edge ship -> fix \(by gate ship = "rework"\) \[kickback\]/,
      );
    });
  },
);

describe("a rework without --criteria", BESIDE, () => {
  it("leaves the criteria, the prompts and the record as they were", async () => {
    const w = await waiting();
    const answer = await w.run(["answer", w.gateId, "rework", "--text", "Go."]);
    expect(answer.code, answer.err).toBe(0);
    const answered = (await logOf(w.home, w.taskId)).find(
      (e) => e.type === "gate.answered",
    );
    expect(answered?.payload).not.toHaveProperty("criteria");
    const now = await shown(w);
    expect(now.criteria).toEqual([{ id: "AC1", text: OLD }]);
    expect(now).not.toHaveProperty("criteriaChange");
    expect(w.prompts("implement")[1]).toContain(
      `## Acceptance criteria\nGiven with the task's request. The change is done when every one of them holds; build and test against this list, and a review checks each of them by its id:\n\n- \`AC1\` ${OLD}`,
    );
    const review = w.prompts("review")[1];
    expect(review).toContain(
      `## Acceptance criteria\nGiven with the task's request:\n- \`AC1\` ${OLD}`,
    );
    expect(review).toContain("approved, 0 finding(s); every criterion met");
    expect(review).toContain(
      "The runtime collected no proof evidence for this task.",
    );
  });
});
