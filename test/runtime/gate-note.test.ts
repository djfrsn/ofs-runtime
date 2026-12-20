/**
 * Writing the note on an open gate (`ofs gate note`, `D-note-1`): who may write one, what the text
 * must be, and what happens to it over time. What the readers show, that a note is no lock, and
 * that `ofs verify` stays clean are in `gate-note-readers.test.ts`.
 *
 * Every clock here is injected (`gate-note-helpers.ts`), so nothing depends on time passing while
 * the suite runs. Nothing calls a model.
 */
import { describe, expect, it } from "vitest";
import {
  AGENT_SHELL,
  atShipGate,
  BASE,
  clearNote,
  gateJson,
  MINUTE,
  note,
  noteAs,
  payloads,
} from "./gate-note-helpers.js";
import { parseJson, present, useTemp } from "./helpers.js";
import { z } from "zod";

const temp = useTemp();

describe("ofs gate note: a person's note", () => {
  it("is recorded with who, the text and the channel, and ofs verify stays clean", async () => {
    const g = await atShipGate(temp, "person");
    const noted = await note(g, "verifying the branch, checks running");
    expect(noted.code, noted.err).toBe(0);
    expect(noted.out).toContain(
      `noted gate ship (${g.gateId}) of task ${g.taskId} in ${g.factory} as human: verifying the branch, checks running`,
    );
    expect(await payloads(g, "gate.noted")).toMatchObject([
      {
        gateId: g.gateId,
        gate: "ship",
        by: "human",
        channel: "cli",
        interactive: true,
        text: "verifying the branch, checks running",
      },
    ]);
    // Nothing of the task moved: no answer, and the gate is still open.
    expect(await payloads(g, "gate.answered")).toEqual([]);
    const verified = await g.run(["verify", g.taskId]);
    expect(verified.code, verified.err).toBe(0);
    expect(verified.out).toContain("consistent");
  });

  it("refuses an empty text, a text of several lines and one that is too long", async () => {
    const g = await atShipGate(temp, "text");
    const cases: Array<[string, string]> = [
      ["   ", "--text is empty"],
      ["first line\nsecond line", "a note is one line"],
      [
        "x".repeat(201),
        "a note is at most 200 characters, and this --text has 201",
      ],
    ];
    for (const [text, message] of cases) {
      const refused = await note(g, text);
      expect(refused.code, text).toBe(2);
      expect(refused.err, text).toContain(message);
    }
    expect(await payloads(g, "gate.noted")).toEqual([]);

    // Neither --text nor --clear, and both at once, are usage errors of the command itself.
    const neither = await g.run(["gate", "note", g.gateId], { now: BASE });
    expect(neither.code).toBe(2);
    expect(neither.err).toContain("--text is required");
    const both = await g.run(
      ["gate", "note", g.gateId, "--text", "x", "--clear"],
      { now: BASE },
    );
    expect(both.code).toBe(2);
    expect(both.err).toContain("opposite things");
  });

  it("is refused inside a coding agent's shell without --as, as ofs answer is", async () => {
    const g = await atShipGate(temp, "channel");
    const refused = await g.run(
      ["gate", "note", g.gateId, "--text", "looking"],
      AGENT_SHELL,
    );
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(
      "this command runs inside a coding agent (CLAUDECODE is set)",
    );
    expect(await payloads(g, "gate.noted")).toEqual([]);
  });
});

describe("ofs gate note --as: a delegate's note", () => {
  it("is allowed by a rule that covers the gate, whatever the rule's answers say", async () => {
    const g = await atShipGate(temp, "covered");
    // A rule limited to `approve` still lets its delegate note the gate (D-note-2).
    g.declare({
      "foreman-bot": {
        gates: [
          {
            factory: g.factory,
            gate: "ship",
            stage: "implement",
            answers: ["approve"],
          },
        ],
      },
    });
    const noted = await noteAs(g, "checks green, reading the diff");
    expect(noted.code, noted.err).toBe(0);
    expect(noted.out).toContain(
      "as foreman-bot (delegate): checks green, reading the diff",
    );
    expect(await payloads(g, "gate.noted")).toMatchObject([
      {
        by: "delegate",
        delegate: "foreman-bot",
        channel: "cli",
        interactive: false,
        text: "checks green, reading the diff",
        rule: {
          factory: g.factory,
          gate: "ship",
          stage: "implement",
          answers: ["approve"],
        },
      },
    ]);
  });

  it("is refused without a rule that covers the gate, and for a delegate nobody declared", async () => {
    const g = await atShipGate(temp, "uncovered");
    const unknown = await noteAs(g, "looking");
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain(
      'refusing to note a gate as foreman-bot: this machine declares no delegate "foreman-bot"',
    );

    g.declare({
      "foreman-bot": { gates: [{ factory: g.factory, gate: "release" }] },
    });
    const otherGate = await noteAs(g, "looking");
    expect(otherGate.code).toBe(2);
    expect(otherGate.err).toContain(
      `refusing to note a gate as foreman-bot: no rule of this delegate covers gate ship of stage implement in ${g.factory}.`,
    );
    expect(await payloads(g, "gate.noted")).toEqual([]);
  });

  it("is refused inside an agent session the runtime started", async () => {
    const g = await atShipGate(temp, "session");
    g.declare({
      "foreman-bot": { gates: [{ factory: g.factory, gate: "ship" }] },
    });
    const refused = await g.run(
      ["gate", "note", g.gateId, "--text", "looking", "--as", "foreman-bot"],
      { env: { OFS_AGENT_SESSION: "1" }, interactive: false, now: BASE },
    );
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(
      "refusing to note a gate as foreman-bot: this command runs inside an agent session (OFS_AGENT_SESSION is set), and a worker of a task never notes a gate.",
    );
    expect(await payloads(g, "gate.noted")).toEqual([]);
  });

  it("is allowed on a gate that declares x-ofs.answeredBy: person, which the delegate may not answer", async () => {
    const g = await atShipGate(temp, "personal", {
      shipGateXOfs: "            answeredBy: person\n",
    });
    g.declare({
      "foreman-bot": { gates: [{ factory: g.factory, gate: "ship" }] },
    });
    // A note is not an answer, so the declaration does not refuse it (D-note-2).
    const noted = await noteAs(g, "verifying for the owner");
    expect(noted.code, noted.err).toBe(0);
    expect(await payloads(g, "gate.noted")).toMatchObject([
      { by: "delegate", delegate: "foreman-bot" },
    ]);
    // The answer is still refused, with the sentence it had before.
    const refused = await g.run(
      ["answer", g.gateId, "approve", "--as", "foreman-bot", "--no-run"],
      AGENT_SHELL,
    );
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("so only a person may answer it.");
  });
});

describe("the note of a gate over time", () => {
  it("is replaced by a newer note, while the log keeps both", async () => {
    const g = await atShipGate(temp, "second");
    expect((await note(g, "first look")).code).toBe(0);
    expect((await note(g, "second look", BASE + MINUTE)).code).toBe(0);
    expect(await payloads(g, "gate.noted")).toMatchObject([
      { text: "first look" },
      { text: "second look" },
    ]);
    const shown = parseJson(
      z.looseObject({ gate: gateJson }),
      (
        await g.run(["gate", "note", g.gateId, "--text", "third", "--json"], {
          now: BASE + 2 * MINUTE,
        })
      ).out,
    );
    expect(shown.gate.note?.text).toBe("third");
  });

  it("is withdrawn by --clear, and a gate with no note refuses it", async () => {
    const g = await atShipGate(temp, "clear");
    const nothing = await clearNote(g);
    expect(nothing.code).toBe(2);
    expect(nothing.err).toContain("it has no note");

    expect((await note(g, "looking at the diff")).code).toBe(0);
    const cleared = await clearNote(g, BASE + MINUTE);
    expect(cleared.code, cleared.err).toBe(0);
    expect(cleared.out).toContain(
      `withdrew the note on gate ship (${g.gateId}) of task ${g.taskId} in ${g.factory}`,
    );
    expect(await payloads(g, "gate.note_cleared")).toMatchObject([
      { gateId: g.gateId, by: "human", text: "looking at the diff" },
    ]);
    // The readers show none from here on; the log still holds the note and its withdrawal.
    const inbox = await g.run(["inbox"], { now: BASE + MINUTE });
    expect(inbox.out).not.toContain("note:");
    const log = await g.run(["log", g.taskId]);
    expect(log.out).toContain(
      'gate ship noted by human via cli: "looking at the diff"',
    );
    expect(log.out).toContain("gate ship note withdrawn by human via cli");
  });

  it("is shown as stale past the machine's limit, by the reader's clock alone", async () => {
    const g = await atShipGate(temp, "stale");
    expect((await note(g, "verifying the branch")).code).toBe(0);

    // The default limit is 30 minutes: fresh at 29, stale at 31.
    const fresh = await g.run(["inbox"], { now: BASE + 29 * MINUTE });
    expect(fresh.out).toContain("note: human, 29m ago: verifying the branch");
    const stale = await g.run(["inbox"], { now: BASE + 31 * MINUTE });
    expect(stale.out).toContain(
      "note: human, 31m ago (stale): verifying the branch",
    );

    // Nothing of the staleness was written: the same event, read with another limit.
    g.staleAfter(60);
    const wider = await g.run(["inbox", "--json"], { now: BASE + 31 * MINUTE });
    const gates = parseJson(z.array(gateJson), wider.out);
    expect(gates[0]?.note).toMatchObject({
      text: "verifying the branch",
      ageSeconds: 31 * 60,
      stale: false,
    });
    const [written] = await payloads(g, "gate.noted");
    expect(written).toMatchObject({ text: "verifying the branch" });
    expect(Object.keys(present(written, "the note event"))).not.toContain(
      "stale",
    );
  });
});
