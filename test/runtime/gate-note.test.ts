/**
 * Writing the note on an open gate (`ofs gate note`, `391`): who may write one, what the text
 * must be, and what happens to it over time. What the readers show, that a note is no lock, and
 * that `ofs verify` stays clean are in `gate-note-readers.test.ts`.
 *
 * Every clock here is injected (`gate-note-helpers.ts`), so nothing depends on time passing while
 * the suite runs. Nothing calls a model.
 */
import { appendFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { configPath } from "../../src/registry/config.js";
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

const temp = useTemp();

describe("ofs gate note: a person's note", () => {
  it("is recorded with who, the text and the channel", async () => {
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
    // A person's note says nothing of a delegate or a rule.
    const [written] = await payloads(g, "gate.noted");
    expect(written?.["delegate"]).toBeUndefined();
    expect(written?.["rule"]).toBeUndefined();
  });

  it("goes through the human channel: it is refused inside a coding agent's shell", async () => {
    const g = await atShipGate(temp, "channel");
    const refused = await g.run(
      ["gate", "note", g.gateId, "--note", "looking"],
      { ...AGENT_SHELL, now: BASE },
    );
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(
      "this command runs inside a coding agent (CLAUDECODE is set)",
    );
    expect(await payloads(g, "gate.noted")).toEqual([]);
  });

  it("needs a text that is one line of plain text, not empty and not too long", async () => {
    const g = await atShipGate(temp, "text");
    const missing = await g.run(["gate", "note", g.gateId], { now: BASE });
    expect(missing.code).toBe(2);
    expect(missing.err).toContain("--note is required");

    const empty = await note(g, "   ");
    expect(empty.code).toBe(2);
    expect(empty.err).toContain("--note is empty");

    // Every way of ending a line, and the characters that rewrite a terminal's display: the note
    // is printed on the gate's own line in `ofs inbox`, and nothing in it may move the rest.
    for (const text of [
      "looking\nat the diff",
      "looking\rat the diff",
      "looking\tat the diff",
      // The Unicode line and paragraph separators, the next-line character, an escape
      // sequence and a right-to-left override, each written as an escape so that this file
      // holds no character that ends a line of source or moves a terminal's cursor.
      "looking\u2028at the diff",
      "looking\u2029at the diff",
      "looking\u0085at the diff",
      "looking\u001b[2K at the diff",
      "looking \u202eat the diff",
      // At the end, where trimming would have taken it off: the rule is about the text as given.
      "looking at the diff\n",
      "\tlooking at the diff",
    ]) {
      const refused = await note(g, text);
      expect(refused.code, JSON.stringify(text)).toBe(2);
      expect(refused.err, JSON.stringify(text)).toContain(
        "a note is one line of plain text",
      );
    }

    const long = await note(g, "x".repeat(201));
    expect(long.code).toBe(2);
    expect(long.err).toContain(
      "at most 200 characters, and this --note has 201",
    );

    // Characters, not the units JavaScript stores them in: 201 emoji are 201 characters, not 402.
    const tooManyEmoji = await note(g, "\u{1F642}".repeat(201));
    expect(tooManyEmoji.code).toBe(2);
    expect(tooManyEmoji.err).toContain(
      "at most 200 characters, and this --note has 201",
    );

    const both = await g.run(
      ["gate", "note", g.gateId, "--note", "looking", "--clear"],
      { now: BASE },
    );
    expect(both.code).toBe(2);
    expect(both.err).toContain("--note and --clear ask for opposite things");
    expect(await payloads(g, "gate.noted")).toEqual([]);

    // The spaces around the text are taken off, and the note is what is left. Two hundred emoji
    // are two hundred characters, so that note is written as it was given.
    const spaced = await note(g, "   verifying the branch   ");
    expect(spaced.code, spaced.err).toBe(0);
    const emoji = await note(g, "\u{1F642}".repeat(200), BASE + MINUTE);
    expect(emoji.code, emoji.err).toBe(0);
    expect(await payloads(g, "gate.noted")).toMatchObject([
      { text: "verifying the branch" },
      { text: "\u{1F642}".repeat(200) },
    ]);
  });

  it("is refused on a gate that was already answered, and on an unknown gate", async () => {
    const g = await atShipGate(temp, "closed");
    expect((await g.run(["answer", g.gateId, "approve"])).code).toBe(0);
    const late = await note(g, "too late", BASE + MINUTE);
    expect(late.code).toBe(2);
    expect(late.err).toContain(
      `gate ${g.gateId} was already answered, and only an open gate takes a note.`,
    );

    const unknown = await g.run(
      ["gate", "note", "g-nosuchgate", "--note", "looking"],
      { now: BASE },
    );
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain(
      "no gate g-nosuchgate in any registered factory",
    );
  });
});

describe("ofs gate note --as: a delegate's note", () => {
  it("is recorded with the delegate and the rule that covers the gate", async () => {
    const g = await atShipGate(temp, "delegate");
    g.declare({
      "foreman-bot": {
        gates: [
          {
            factory: g.factory,
            gate: "ship",
            stage: "implement",
            // The rule's answers decide what it may answer; a note is not an answer (392).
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
      ["gate", "note", g.gateId, "--note", "looking", "--as", "foreman-bot"],
      { env: { OFS_AGENT_SESSION: "1" }, interactive: false, now: BASE },
    );
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(
      "refusing to note a gate as foreman-bot: this command runs inside an agent session (OFS_AGENT_SESSION is set), and a worker of a task never notes a gate.",
    );
    expect(await payloads(g, "gate.noted")).toEqual([]);
  });

  it("is allowed on a gate that declares x-ofs.answeredBy: person, which it still may not answer", async () => {
    const g = await atShipGate(temp, "personal", {
      shipGateXOfs: "            answeredBy: person\n",
    });
    g.declare({
      "foreman-bot": { gates: [{ factory: g.factory, gate: "ship" }] },
    });
    // A note is not an answer, so the declaration does not refuse it (392).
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
        await g.run(["gate", "note", g.gateId, "--note", "third", "--json"], {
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

    // The edge: stale only once the note is *older* than the limit, by the elapsed time and not
    // by the rounded age a reader prints (half a second before 30 minutes is not 30 minutes).
    const atLimit = await g.run(["inbox", "--json"], {
      now: BASE + 30 * MINUTE,
    });
    expect(parseJson(z.array(gateJson), atLimit.out)[0]?.note?.stale).toBe(
      false,
    );
    const justUnder = await g.run(["inbox", "--json"], {
      now: BASE + 30 * MINUTE - 500,
    });
    expect(parseJson(z.array(gateJson), justUnder.out)[0]?.note).toMatchObject({
      ageSeconds: 30 * 60,
      stale: false,
    });
    const justOver = await g.run(["inbox", "--json"], {
      now: BASE + 30 * MINUTE + 1,
    });
    expect(parseJson(z.array(gateJson), justOver.out)[0]?.note?.stale).toBe(
      true,
    );

    // The removed key changes nothing, and is named.
    const file = configPath({ OFS_HOME: g.home });
    appendFileSync(file, "gateNotes: { staleMinutes: 60 }\n");
    const still = await g.run(["inbox", "--json"], { now: BASE + 31 * MINUTE });
    expect(parseJson(z.array(gateJson), still.out)[0]?.note?.stale).toBe(true);
    expect(still.err).toBe(
      `warning: ${file}: gateNotes.staleMinutes does nothing now: a note on a gate is stale after 30 minutes; remove it\n`,
    );
    // Nothing of the staleness was written.
    const [written] = await payloads(g, "gate.noted");
    expect(written).toMatchObject({ text: "verifying the branch" });
    expect(Object.keys(present(written, "the note event"))).not.toContain(
      "stale",
    );
  });
});
