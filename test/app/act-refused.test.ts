// @module-tag protection
/**
 * Every refusal of an act of the control room's server (docs/ui.md, "The acting routes"): each rule
 * a request breaks has its own answer, and nothing is answered at the gate.
 */
import { describe, expect, it } from "vitest";
import {
  ACT_BODY_LIMIT,
  ACT_TOKEN_HEADER,
  ANSWER_PATH,
  SESSION_PATH,
} from "../../src/app/act.js";
import {
  AGENT,
  answers,
  atShipGate,
  declare,
  refusal,
  room,
  send,
  type Sent,
} from "./act-helpers.js";

describe("an act that is refused", () => {
  it("has its own answer for each rule it breaks, never a CORS header, and logs nothing", async () => {
    const g = await atShipGate("refused");
    const r = await room(g.home);
    const { token = "" } = await r.session();
    const good = {
      Origin: r.origin,
      "Content-Type": "application/json",
      [ACT_TOKEN_HEADER]: token,
    };
    const body = JSON.stringify({ gate: g.gateId, choice: "approve" });
    const without = (name: string) =>
      Object.fromEntries(Object.entries(good).filter(([key]) => key !== name));
    const cases: [what: string, sent: Promise<Sent>, status: number][] = [
      ["GET", send(r.port, "GET", ANSWER_PATH, good), 405],
      ["PUT", send(r.port, "PUT", ANSWER_PATH, good, body), 405],
      ["no Origin", r.post(body, without("Origin")), 403],
      [
        "another site's Origin",
        r.post(body, { ...good, Origin: "http://evil.example" }),
        403,
      ],
      [
        "this address on another port",
        r.post(body, { ...good, Origin: "http://127.0.0.1:1" }),
        403,
      ],
      ["Origin null", r.post(body, { ...good, Origin: "null" }), 403],
      ["no token", r.post(body, without(ACT_TOKEN_HEADER)), 403],
      [
        "a wrong token",
        r.post(body, { ...good, [ACT_TOKEN_HEADER]: `${token}x` }),
        403,
      ],
      ["no Content-Type", r.post(body, without("Content-Type")), 415],
      [
        "a form",
        r.post(body, {
          ...good,
          "Content-Type": "application/x-www-form-urlencoded",
        }),
        415,
      ],
      [
        "plain text",
        r.post(body, { ...good, "Content-Type": "text/plain" }),
        415,
      ],
      [
        "a body over the limit",
        r.post(
          JSON.stringify({ gate: g.gateId, text: "x".repeat(ACT_BODY_LIMIT) }),
          good,
        ),
        413,
      ],
      ["a body that is not JSON", r.post("{", good), 400],
      ["a body that is no object", r.post('"approve"', good), 400],
      ["no gate", r.post(JSON.stringify({ choice: "approve" }), good), 400],
      [
        "a field the route does not know",
        r.post(JSON.stringify({ gate: g.gateId, as: "sam" }), good),
        400,
      ],
      [
        "a whole list with single changes",
        r.post(
          JSON.stringify({
            gate: g.gateId,
            criteria: ["a"],
            addCriteria: ["b"],
          }),
          good,
        ),
        400,
      ],
      ["a gate that is not there", r.answer({ gate: "g-nosuch" }), 404],
      ["what is no gate id", r.answer({ gate: "../state.db" }), 404],
      [
        "an answer the gate does not take",
        r.answer({ gate: g.gateId, choice: "maybe" }),
        422,
      ],
      ["no answer at all", r.answer({ gate: g.gateId }), 422],
      [
        "criteria with an answer that does not send the task back",
        r.answer({ gate: g.gateId, choice: "approve", addCriteria: ["More."] }),
        422,
      ],
      ["another act", send(r.port, "POST", "/api/act/cancel", good, body), 404],
    ];
    for (const [what, sending, status] of cases) {
      const sent = await sending;
      expect([what, sent.status]).toEqual([what, status]);
      expect(refusal(sent).error, what).not.toBe("");
      expect(
        Object.keys(sent.headers).filter((h) => h.startsWith("access-control")),
        what,
      ).toEqual([]);
      expect(sent.headers["content-security-policy"], what).toContain(
        "form-action 'none'",
      );
      expect(sent.headers["set-cookie"], what).toBeUndefined();
    }
    expect(
      (await send(r.port, "GET", ANSWER_PATH, good)).headers["allow"],
    ).toBe("POST");
    // A refusal of the runtime comes with the command that does the same from a terminal.
    const invalid = await r.answer({ gate: g.gateId, choice: "maybe" });
    expect(refusal(invalid).command).toBe(`ofs answer ${g.gateId} maybe`);
    expect(invalid.body).not.toContain(g.home);
    expect(await answers(g)).toEqual([]);
    // Every other address still answers only GET.
    const read = await send(r.port, "POST", SESSION_PATH, good, body);
    expect([read.status, read.headers["allow"]]).toEqual([405, "GET"]);
  });

  it("refuses a delegate what its rule does not allow, in the words of the command line", async () => {
    const g = await atShipGate("notallowed");
    declare(g.home, {
      "foreman-bot": {
        gates: [{ factory: g.factory, gate: "ship", answers: ["approve"] }],
      },
    });
    const r = await room(g.home, AGENT);
    const sent = await r.answer({ gate: g.gateId, choice: "reject" });
    expect(sent.status).toBe(403);
    expect(refusal(sent)).toEqual({
      error: expect.stringContaining(
        "refusing to answer a gate as foreman-bot: its rule for",
      ),
      command: `ofs answer ${g.gateId} reject`,
    });
    declare(g.home, {});
    const undeclared = await r.answer({ gate: g.gateId, choice: "approve" });
    expect(undeclared.status).toBe(403);
    expect(refusal(undeclared).error).toContain("declares no delegate");
    expect(await answers(g)).toEqual([]);
  });
});
