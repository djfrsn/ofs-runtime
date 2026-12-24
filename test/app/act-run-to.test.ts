/**
 * How far a task runs, said with an answer from the page (`to` of `POST /api/act/answer`): it is
 * `ofs answer --to`, taken and refused by the same rule and in the same words.
 */
import { describe, expect, it } from "vitest";
import {
  AGENT,
  answers,
  atShipGate,
  declare,
  refusal,
  room,
} from "./act-helpers.js";

describe("an answer from the page that says how far the task runs", () => {
  it("is recorded with its target for a person, and a target the factory does not have is refused with the command", async () => {
    const g = await atShipGate("runto");
    const r = await room(g.home);
    const wrong = await r.answer({
      gate: g.gateId,
      choice: "approve",
      to: "reviewed",
    });
    expect(wrong.status, wrong.body).toBe(422);
    expect(refusal(wrong)).toMatchObject({
      error: `"reviewed" is no target of this task's factory (--to takes: next)`,
      command: `ofs answer ${g.gateId} approve --to reviewed`,
    });
    expect(await answers(g)).toEqual([]);
    const sent = await r.answer({
      gate: g.gateId,
      choice: "approve",
      to: "next",
    });
    expect(sent.status, sent.body).toBe(200);
    expect(await answers(g)).toEqual([
      expect.objectContaining({
        gateId: g.gateId,
        choice: "approve",
        to: "next",
        by: "human",
        channel: "control-room",
      }),
    ]);
  });

  it("is refused to a delegate, whose rule covers the gate, in the sentence of the command", async () => {
    const g = await atShipGate("runtodelegate");
    declare(g.home, {
      "foreman-bot": {
        gates: [{ factory: g.factory, gate: "ship", answers: ["approve"] }],
      },
    });
    const r = await room(g.home, AGENT);
    const sent = await r.answer({
      gate: g.gateId,
      choice: "approve",
      to: "next",
    });
    expect(sent.status, sent.body).toBe(422);
    expect(refusal(sent).error).toContain(
      "only a person says how far a task runs (--to)",
    );
    expect(await answers(g)).toEqual([]);
    // Without the target the same delegate answers.
    const plain = await r.answer({ gate: g.gateId, choice: "approve" });
    expect(plain.status, plain.body).toBe(200);
  });
});
