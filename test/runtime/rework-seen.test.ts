// @module-tag protection
/**
 * What an answer's note does to the reviews after it (docs/review.md): the reviewer is shown it and
 * who gave it. A criterion the answer removes by its option is not judged; no words remove one.
 */
import { describe, expect, it } from "vitest";
import type { FakeReply } from "../../src/exec/fake-agent.js";
import { updateConfig } from "../../src/registry/config.js";
import { BESIDE } from "../helpers/beside.js";
import { logOf } from "../review/helpers.js";
import { gateIdFrom, personEnv, present } from "./helpers.js";
import {
  criteriaFile,
  OLD,
  shown,
  waiting,
  type Waiting,
} from "./rework-helpers.js";

const STAYS = "Given no name, then the greeting says so.";
const DROPS = "AC1 is dropped.\nThe greeting is at most ten letters.";

/** What `ofs answer` prints when the text names a criterion and none was removed. */
const NONE_REMOVED =
  "no criterion was removed: an answer removes one with --remove-criterion <id>\n";

const answer = async (w: Waiting, gate: string, ...args: string[]) => {
  const done = await w.run(["answer", gate, ...args]);
  expect(done.code, done.err).toBe(0);
  return done.out;
};

/** The criteria the last review of the task answered. */
const judged = async (w: Waiting) => {
  const log = await logOf(w.home, w.taskId);
  const last = log.findLast(
    (e) => e.type === "output.accepted" && e.stage === "review",
  );
  return last?.payload;
};

describe("a note at a gate", BESIDE, () => {
  it("AC1, AC3: is shown to every later review with who gave it, and removes no criterion", async () => {
    const w = await waiting({ given: [OLD, STAYS] });
    const note = "The greeting is at most ten letters,\nnot twenty.";
    const out = await answer(w, w.gateId, "rework", "--text", note);
    expect(out).not.toContain(NONE_REMOVED);
    const reviews = w.prompts("review");
    expect(reviews[0]).not.toContain("## Decisions given at a gate");
    const said = new RegExp(
      `Gate \`ship\` of stage \`ship\`, gate id \`${w.gateId}\`\\.\nAnswered \`rework\` by \\S.* at \\S+Z:\n> The greeting is at most ten letters,\n> not twenty\\.\n`,
    );
    expect(reviews[1]).toMatch(said);
    expect(reviews[1]).toContain("the answer holds");
    expect(reviews[1]).toContain(`- \`AC1\` ${OLD}\n- \`AC2\` ${STAYS}`);
    expect((await shown(w)).criteriaChange).toBeUndefined();
    // A later review is a new conversation: it is told again.
    await answer(w, gateIdFrom(out), "rework");
    expect(w.prompts("review")[2]).toMatch(said);
  });

  it("AC2: a criterion the answer removes by its option is not judged, and the record says which answer did", async () => {
    const w = await waiting({ given: [OLD, STAYS] });
    updateConfig(personEnv({ OFS_HOME: w.home }), (config) => {
      config.delegates = {
        "foreman-bot": {
          gates: [
            { factory: "review-test", gate: "ship", answers: ["rework"] },
          ],
        },
      };
    });
    const flags = ["--text", DROPS, "--remove-criterion", "AC1"];
    const as = ["--as", "foreman-bot"];
    const out = await answer(w, w.gateId, "rework", ...flags, ...as);
    expect(out).not.toContain(NONE_REMOVED);
    const review = present(w.prompts("review")[1], "the second review");
    expect(review).toContain("Since the last review: `AC1` removed.");
    expect(review).not.toContain(`\`AC1\` ${OLD}`);
    expect(review).toMatch(/Answered `rework` by .*foreman-bot.*:\n> AC1 is/);
    expect(await judged(w)).toMatchObject({
      outputs: { verdict: "approved", criteria: [{ id: "AC2" }] },
    });
    expect((await w.run(["show", w.taskId])).out).toMatch(
      / {4}AC1 removed at gate ship by foreman-bot \(delegate\) at \S+Z: Given a name/,
    );
  });

  it("AC3: that names a criterion and removes none leaves it in force, and the command says so", async () => {
    const w = await waiting({ given: [OLD, STAYS] });
    const out = await answer(w, w.gateId, "rework", "--text", DROPS);
    expect(out.split(NONE_REMOVED)).toHaveLength(2);
    expect((await shown(w)).criteria).toHaveLength(2);
    // A whole list that leaves the criterion out does remove it.
    const list = ["--text", DROPS, "--criteria", criteriaFile(STAYS)];
    const next = await answer(w, gateIdFrom(out), "rework", ...list);
    expect(next).not.toContain(NONE_REMOVED);
    const again = ["rework", "--text", "Criterion 2 stays.", "--no-run"];
    const json = await answer(w, gateIdFrom(next), ...again, "--json");
    expect(json).not.toContain(NONE_REMOVED);
  });
});

/** An implementer that asks once, in words that claim a criterion is dropped, and says so when done. */
const CLAIMS = "AC1 is dropped. I recommend that.";
const claiming = () => {
  let turns = 0;
  return waiting({
    given: [OLD, STAYS],
    stages: {
      implement: {
        worker: "implementer",
        prompt: "Make the change.",
        outputs: "A summary.",
        gates: {
          blocked: {
            prompt: "Only when you cannot go on.",
            outputs: "go-on",
            "x-ofs": { openIf: "requested", answers: ["go-on"] },
          },
        },
        to: "review",
      },
    },
    extra: [
      {
        kind: "stage",
        stage: "implement",
        reply: (): FakeReply => {
          turns += 1;
          return turns === 1
            ? {
                result: {
                  status: "needs_gate",
                  gate: "blocked",
                  question: CLAIMS,
                },
              }
            : { result: { status: "done", outputs: { summary: CLAIMS } } };
        },
      },
    ],
  });
};

describe("a worker that says a criterion is dropped", BESIDE, () => {
  it("AC4: drops nothing, in its question or in its outputs", async () => {
    const w = await claiming();
    await answer(w, w.gateId, "go-on");
    const review = present(w.prompts("review")[0], "the review");
    expect(review).toContain(`- \`AC1\` ${OLD}\n- \`AC2\` ${STAYS}`);
    expect(await judged(w)).toMatchObject({
      outputs: { criteria: [{ id: "AC1" }, { id: "AC2" }] },
    });
    expect((await shown(w)).criteriaChange).toBeUndefined();
  });
});
