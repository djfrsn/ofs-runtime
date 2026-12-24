/**
 * Single changes to a task's criteria with a rework (`ofs answer <gate> <choice>
 * --add-criterion`, `--remove-criterion`, `--change-criterion`, docs/cli.md): what is recorded,
 * what the command prints before it records, what the reviewer is then told, what the MCP record
 * carries, and what is refused with nothing logged.
 */
import { describe, expect, it } from "vitest";
import { agentTaskDetail } from "../../src/mcp/records.js";
import { updateConfig } from "../../src/registry/config.js";
import { getTask } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { logOf } from "../review/helpers.js";
import { BESIDE } from "../helpers/beside.js";
import { gateIdFrom, personEnv, present } from "./helpers.js";
import {
  criteriaFile,
  NEW,
  OLD,
  refused,
  rework,
  shown,
  waiting,
} from "./rework-helpers.js";

const STAYS = "Given no name, then the greeting says so.";
const REWORDED = "Given no name, then the greeting asks for one.";

/** The flags of one removal, one new text and one addition, after the choice `rework`. */
const EDITS = [
  "rework",
  "--remove-criterion",
  "AC1",
  "--change-criterion",
  `AC2=${REWORDED}`,
  "--add-criterion",
  NEW,
];

const AFTER = [
  { id: "AC2", text: REWORDED },
  { id: "AC3", text: NEW },
];

describe("a factory with x-ofs.request.maxCriteria", BESIDE, () => {
  it("refuses a request with more, and an answer that would leave more, and takes one within it", async () => {
    const over = await waiting({ given: [OLD] }).then((w) =>
      w.run(["run", "More.", "--criteria", criteriaFile(OLD, STAYS, NEW)]),
    );
    // No limit set: three criteria are taken.
    expect(over.code, over.err).toBe(0);

    const w = await waiting({
      given: [OLD, STAYS],
      request: { maxCriteria: 2 },
    });
    const many = await w.run([
      "run",
      "More.",
      "--criteria",
      criteriaFile(OLD, STAYS, NEW),
    ]);
    expect(many.code).toBe(2);
    expect(many.err).toContain(
      "3 acceptance criteria are more than a task of this factory may have (x-ofs.request.maxCriteria: 2 in its factory.yaml)",
    );
    const limit =
      "3 acceptance criteria are more than a task of this factory may have";
    await refused(w, ["rework", "--add-criterion", NEW], limit);
    await refused(
      w,
      ["rework", "--criteria", criteriaFile(OLD, STAYS, NEW)],
      limit,
    );
    // One removed and one added leaves two: within the limit.
    const swapped = await w.run([
      "answer",
      w.gateId,
      "rework",
      "--remove-criterion",
      "AC1",
      "--add-criterion",
      NEW,
    ]);
    expect(swapped.code, swapped.err).toBe(0);
  });
});

describe("a rework with single changes to the criteria", BESIDE, () => {
  it("records them, says them before it records, and tells the reviewer what changed since its review", async () => {
    const w = await waiting({ given: [OLD, STAYS] });
    const answer = await w.run(["answer", w.gateId, ...EDITS]);
    expect(answer.code, answer.err).toBe(0);
    expect(answer.out).toContain(
      `acceptance criteria from this answer on:\n  changed AC2: ${REWORDED}\n  added AC3: ${NEW}\n  removed AC1: ${OLD}\nanswered gate ship`,
    );

    const log = await logOf(w.home, w.taskId);
    expect(log.find((e) => e.type === "gate.answered")?.payload).toMatchObject({
      choice: "rework",
      criteria: AFTER,
      criteriaOps: [
        { op: "remove", id: "AC1" },
        { op: "change", id: "AC2", text: REWORDED },
        { op: "add", id: "AC3", text: NEW },
      ],
    });
    const now = await shown(w);
    expect(now.criteria).toEqual(AFTER);
    expect((await w.run(["show", w.taskId])).out).toMatch(
      / {4}AC1 removed at gate ship by human at \S+Z: .*\n {4}AC2 changed at gate ship by human at \S+Z\n {4}AC3 added at gate ship/,
    );

    const list = `- \`AC2\` ${REWORDED}\n- \`AC3\` ${NEW}`;
    expect(w.prompts("implement")[1]).toContain(list);
    const review = present(w.prompts("review")[1], "the second review");
    expect(review).toMatch(
      /The criteria were changed at gate ship by human at \S+Z\. Since the last review: `AC1` removed; `AC2` changed; `AC3` added\. A criterion not named there is as that review saw it\. These are all that are in force, and they replace every one given before:\n- `AC2` /,
    );
    expect(review).toContain(list);
    expect(review).not.toContain(OLD);

    // The record an agent reads names the answer the criteria come from.
    const rt = openRuntime({ env: personEnv({ OFS_HOME: w.home }) });
    try {
      const record = agentTaskDetail(getTask(rt, w.taskId));
      expect(record.criteria).toEqual(AFTER);
      expect(record.criteriaChange).toMatchObject({
        gate: "ship",
        by: "human",
      });
    } finally {
      await rt.close();
    }
  });

  it("names only what the answers since the last review did, and nothing in a first review", async () => {
    const w = await waiting({ given: [OLD, STAYS] });
    const first = await w.run(["answer", w.gateId, ...EDITS]);
    expect(first.code, first.err).toBe(0);
    const second = await w.run([
      "answer",
      gateIdFrom(first.out),
      "rework",
      "--remove-criterion",
      "AC3",
    ]);
    expect(second.code, second.err).toBe(0);
    const reviews = w.prompts("review");
    expect(reviews[0]).toContain("Given with the task's request:");
    expect(reviews[2]).toContain(
      "Since the last review: `AC3` removed. A criterion not named there",
    );
    expect(reviews[2]).toContain(`- \`AC2\` ${REWORDED}\n\n`);
  });

  it("a whole list is said the same way before it is recorded", async () => {
    const w = await waiting({ given: [OLD, STAYS] });
    const answer = await w.run(rework(w.gateId, [STAYS, NEW]));
    expect(answer.code, answer.err).toBe(0);
    expect(answer.out).toContain(
      `acceptance criteria from this answer on:\n  kept AC2: ${STAYS}\n  added AC3: ${NEW}\n  removed AC1: ${OLD}\nanswered gate ship`,
    );
  });

  it("a delegate that may answer rework may give them", async () => {
    const w = await waiting();
    updateConfig(personEnv({ OFS_HOME: w.home }), (config) => {
      config.delegates = {
        "foreman-bot": {
          gates: [
            { factory: "review-test", gate: "ship", answers: ["rework"] },
          ],
        },
      };
    });
    const answer = await w.run(
      [
        "answer",
        w.gateId,
        "rework",
        "--add-criterion",
        NEW,
        "--as",
        "foreman-bot",
      ],
      { CLAUDECODE: "1" },
    );
    expect(answer.code, answer.err).toBe(0);
    const now = await shown(w);
    expect(now.criteria).toEqual([
      { id: "AC1", text: OLD },
      { id: "AC2", text: NEW },
    ]);
    expect(now.criteriaChange?.by).toBe("foreman-bot (delegate)");
  });
});

describe("single changes refused, with nothing logged", BESIDE, () => {
  it("an id that is not in force, one named twice, and a list left empty", async () => {
    const w = await waiting();
    await refused(
      w,
      ["rework", "--remove-criterion", "AC7"],
      `the criteria cannot be changed so at gate ${w.gateId} (ship): no criterion AC7 is in force (they are AC1)`,
    );
    await refused(
      w,
      ["rework", "--remove-criterion", "AC1", "--change-criterion", "AC1=x"],
      "AC1 is named more than once",
    );
    await refused(
      w,
      ["rework", "--remove-criterion", "AC1"],
      "they would leave the task without a criterion",
    );
    await refused(
      w,
      ["rework", "--add-criterion", "   "],
      "a criterion needs a text",
    );
  });

  it("a flag that cannot be read, a whole list beside single changes, and a choice that is no rework", async () => {
    const w = await waiting();
    await refused(
      w,
      ["rework", "--change-criterion", "AC1"],
      'error: --change-criterion "AC1" is not <id>=<text>',
    );
    await refused(
      w,
      ["rework", "--criteria", criteriaFile(NEW), "--add-criterion", NEW],
      "--criteria gives the whole list: it does not go with --add-criterion",
    );
    await refused(
      w,
      ["ship", "--add-criterion", NEW],
      "criteria can be given only with a choice that sends the task back to work",
    );
  });
});
