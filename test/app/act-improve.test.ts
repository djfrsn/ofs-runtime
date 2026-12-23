/**
 * Dismissing a proposal from the control room (`POST /api/act/improve/dismiss`), over a home in
 * which `ofs improve` made the proposal with the scripted agent: the record it leaves is the one
 * `ofs improve dismiss` leaves, a person's alone, and every refusal says why and gives the command.
 * The rules every act is held to before its body is read are in `act-refused.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { ACT_TOKEN_HEADER } from "../../src/app/act.js";
import {
  DISMISS_PATH,
  Dismissed,
  REASON_LIMIT,
} from "../../src/app/act-improve.js";
import { AGENT, declare, refusal, room, send } from "./act-helpers.js";
import { dismiss, proposalsOf, proposed } from "./act-improve-helpers.js";
import { cli } from "../runtime/helpers.js";
import { PERSON } from "./act-helpers.js";

describe("a proposal dismissed from the page", () => {
  it("is marked as ofs improve dismiss marks it, by the person the server acts as, and only once", async () => {
    const p = await proposed();
    const r = await room(p.home);
    const body = {
      factory: p.factoryId,
      proposal: p.proposal,
      reason: "  merged by hand, squashed  ",
    };
    const sent = await dismiss(r, body);
    expect(sent.status, sent.body).toBe(200);
    expect(Dismissed.parse(JSON.parse(sent.body))).toEqual({
      proposal: { id: p.proposal, state: "dismissed" },
    });
    const [record] = proposalsOf(p);
    expect(record?.current).toBe("dismissed");
    expect(record?.dismissed).toEqual({
      at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      by: "sam",
      reason: "merged by hand, squashed",
    });
    // The branch and its commit are left, as the command leaves them.
    expect(record?.git?.commit).toMatch(/^[0-9a-f]{40}$/);
    // The read routes say so at once: the page reads them again after the act.
    const read = await r.get(
      `/api/improve/proposal/${p.proposal}?factory=${p.factoryId}`,
    );
    const row: { proposal: { state: string }; dismissed?: { by: string } } =
      JSON.parse(read.body);
    expect(row.proposal.state).toBe("dismissed");
    expect(row.dismissed?.by).toBe("sam");
    // A second dismissal finds nothing open: 409, with the loop's own sentence and the command.
    const again = await dismiss(r, body);
    expect(again.status).toBe(409);
    expect(refusal(again)).toEqual({
      error: `proposal ${p.proposal} is dismissed, not open; only an open proposal can be dismissed`,
      command: `ofs improve dismiss ${p.proposal} --reason 'merged by hand, squashed' --factory ${p.factoryId}`,
    });
  });

  it("without a reason records none, and what the terminal does afterwards agrees with it", async () => {
    const p = await proposed({ git: false });
    const r = await room(p.home);
    const sent = await dismiss(r, {
      factory: p.factoryId,
      proposal: p.proposal,
    });
    expect(sent.status, sent.body).toBe(200);
    expect(proposalsOf(p)[0]?.dismissed).toEqual({
      at: expect.any(String),
      by: "sam",
    });
    const listed = await cli(["improve", "list", "--factory", p.factoryId], {
      home: p.home,
      env: PERSON,
    });
    expect(listed.out).toMatch(new RegExp(`${p.proposal}\\s+dismissed`));
  });

  it("is refused for a delegate, whatever the config allows it at gates, and nothing is written", async () => {
    const p = await proposed();
    declare(p.home, {
      "foreman-bot": { gates: [{ factory: p.factoryId, gate: "ship" }] },
    });
    const r = await room(p.home, AGENT);
    expect((await r.session()).acts.kind).toBe("delegate");
    const sent = await dismiss(r, {
      factory: p.factoryId,
      proposal: p.proposal,
    });
    expect(sent.status).toBe(403);
    expect(refusal(sent)).toEqual({
      error:
        "foreman-bot is a delegate, and only a person dismisses a proposal: ofs improve dismiss has no delegate",
      command: `ofs improve dismiss ${p.proposal} --factory ${p.factoryId}`,
    });
    expect(proposalsOf(p)[0]?.current).toBe("open");
  });
});

describe("a dismissal that is not taken", () => {
  it("is refused for a proposal or a factory that is not there, and for a body that is no dismissal", async () => {
    const p = await proposed();
    const r = await room(p.home);
    const cases: [body: unknown, status: number, says: RegExp][] = [
      [
        { factory: p.factoryId, proposal: "p-00000000-1" },
        404,
        /no proposal p-00000000-1/,
      ],
      [
        { factory: "nope-00000000", proposal: p.proposal },
        404,
        /no such factory/,
      ],
      [{ factory: p.factoryId, proposal: "../x" }, 400, /not a proposal id/],
      [{ factory: p.factoryId }, 400, /proposal/],
      [
        { factory: p.factoryId, proposal: p.proposal, branch: "main" },
        400,
        /./,
      ],
      [
        {
          factory: p.factoryId,
          proposal: p.proposal,
          reason: "x".repeat(REASON_LIMIT + 1),
        },
        400,
        /reason/,
      ],
    ];
    for (const [body, status, says] of cases) {
      const sent = await dismiss(r, body);
      expect(sent.status, JSON.stringify(body)).toBe(status);
      expect(sent.body, JSON.stringify(body)).toMatch(says);
      expect(sent.body).not.toContain(p.home);
    }
    expect(proposalsOf(p)[0]?.current).toBe("open");
  });

  it("is held to the rules of every act, and a server that only reads has no such route", async () => {
    const p = await proposed();
    const r = await room(p.home);
    const body = JSON.stringify({ factory: p.factoryId, proposal: p.proposal });
    const { token = "" } = await r.session();
    const good = {
      Origin: r.origin,
      "Content-Type": "application/json",
      [ACT_TOKEN_HEADER]: token,
    };
    const post = (headers: Record<string, string>) =>
      send(r.port, "POST", DISMISS_PATH, headers, body);
    expect((await send(r.port, "GET", DISMISS_PATH, good)).status).toBe(405);
    expect(
      (await post({ ...good, Origin: "http://evil.example" })).status,
    ).toBe(403);
    expect((await post({ ...good, [ACT_TOKEN_HEADER]: "x" })).status).toBe(403);
    expect((await post({ ...good, "Content-Type": "text/plain" })).status).toBe(
      415,
    );
    const reading = await room(p.home, PERSON, { readOnly: true });
    expect((await reading.session()).token).toBeUndefined();
    const refused = await send(
      reading.port,
      "POST",
      DISMISS_PATH,
      { ...good, Origin: reading.origin },
      body,
    );
    // Its routes answer only GET, and say why this one does not act.
    expect(refused.status).toBe(403);
    expect(refused.body).toContain("--read-only");
    expect(proposalsOf(p)[0]?.current).toBe("open");
  });
});
