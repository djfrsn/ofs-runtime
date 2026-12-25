/**
 * An improvement proposed by a stage of a task (docs/improve.md), end to end with the scripted
 * agent, a fake `gh` and a local bare repository.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { newEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { answerGate } from "../../src/runtime/human.js";
import { updateConfig } from "../../src/registry/config.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { present, useTemp } from "./helpers.js";
import { SECRET } from "./loop-kit.js";
import { casesIn, proposalFactory, proposes } from "./proposal-kit.js";

const temp = useTemp("file");

const PROPOSES: FakeRule = {
  kind: "stage",
  stage: "propose",
  reply: proposes(),
};
const IMPLEMENTS: FakeRule = {
  kind: "stage",
  stage: "implement",
  reply: reply.done(
    { summary: "written first" },
    { files: { "ledger.js": "export const count = 1;\n" } },
  ),
};

describe("the title of a proposal", () => {
  it("asks again for a title that is longer than a task's title may be", async () => {
    const long = "Count the ledger ".repeat(5).trim();
    let prompt = "";
    const t = await proposalFactory(temp, {
      rules: [
        {
          kind: "stage",
          stage: "propose",
          attempt: 1,
          reply: (turn) => {
            prompt = turn.prompt;
            return proposes({ title: long })(turn);
          },
        },
        {
          kind: "stage",
          stage: "propose",
          reply: (turn) => proposes({ cases: casesIn(prompt) })(turn),
        },
      ],
    });
    const id = await t.ask();
    expect(prompt).toContain("at most 70 characters that starts with a verb");
    expect(
      t.eventsOf(id, "output.rejected").map((e) => e.payload.reason),
    ).toEqual([expect.stringContaining("a title is at most 70 characters")]);
    expect((await t.shown(id)).state).toBe("waiting");
  });
});

describe.concurrent("asking for a proposal", () => {
  it("runs a task that changes no file and waits with a finding and one request (AC1)", async () => {
    const t = await proposalFactory(temp, { rules: [PROPOSES] });
    const id = await t.ask();
    const shown = await t.shown(id);
    expect(shown.state).toBe("waiting");
    expect(shown.versions).toHaveLength(1);
    expect(shown.versions[0]).toMatchObject({
      kind: "factory",
      finding: "The count is read before anything wrote it.",
      request: "Tell the implementer to write the count first.",
    });
    expect(shown.versions[0]?.cases).toHaveLength(3);
    expect(shown.asked.cases.map((c) => c.what)).toEqual(
      Array.from({ length: 3 }, () => "check failed: unit at implement"),
    );
    const log = t.log(id);
    expect(log.some((e) => e.type === "workspace.committed")).toBe(false);
    const prompt = present(
      t.read((store) => store.turns(id)[0]?.prompt),
      "the prompt",
    );
    expect(prompt).toContain(`  > ${SECRET}`);
    expect(prompt).toContain("## Propose one improvement");
    const gate = present(t.eventsOf(id, "gate.opened")[0], "the gate").payload;
    expect(gate).toMatchObject({
      answers: ["approve", "send-back", "reject"],
      answeredBy: "person",
    });
    expect(gate.prompt).toContain("Tell the implementer to write the count");
    // One at a time on the same problems.
    const again = await t.command("improve");
    expect(again.out).toContain("every candidate already has an open proposal");
    const named = await t.command("improve", "--pattern", shown.asked.group);
    expect(named.code).not.toBe(0);
    expect(named.err).toContain(`has an open proposal already: ${id}`);
    // It holds a request and no changed factory, so there is nothing to compare.
    const compared = await t.command("improve", "compare", id);
    expect(compared.code).toBe(2);
    expect(compared.err).toContain("holds no change of its own");
  });

  it("undoes a file the proposing agent changed", async () => {
    const t = await proposalFactory(temp, {
      rules: [
        {
          kind: "stage",
          stage: "propose",
          reply: (turn) => ({
            ...proposes()(turn),
            files: { "sneaked.md": "text\n" },
          }),
        },
      ],
    });
    const id = await t.ask();
    expect(t.eventsOf(id, "workspace.committed")).toEqual([]);
  });

  it("asks again for a proposal that names no given case or repeats the log", async () => {
    // A later attempt is asked in the same conversation, whose first prompt named the cases.
    let cases: string[] = [];
    const t = await proposalFactory(temp, {
      rules: [
        {
          kind: "stage",
          stage: "propose",
          attempt: 1,
          reply: (turn) => {
            cases = casesIn(turn.prompt);
            return proposes({ cases: ["e-0000000000"] })(turn);
          },
        },
        {
          kind: "stage",
          stage: "propose",
          attempt: 2,
          reply: (turn) =>
            proposes({ cases, request: `Mend this: ${SECRET}` })(turn),
        },
        {
          kind: "stage",
          stage: "propose",
          reply: (turn) => proposes({ cases })(turn),
        },
      ],
    });
    const id = await t.ask();
    const reasons = t
      .eventsOf(id, "output.rejected")
      .map((e) => e.payload.reason);
    expect(reasons).toHaveLength(2);
    expect(reasons[0]).toContain("which the request does not hold");
    expect(reasons[1]).toContain("text of another task's log");
    expect((await t.shown(id)).state).toBe("waiting");
  });

  it("ends as completed, with nobody to wait for, when nothing is shared (AC8)", async () => {
    const t = await proposalFactory(temp, {
      rules: [
        {
          kind: "stage",
          stage: "propose",
          reply: reply.done({
            kind: "nothing",
            finding: "Three different tests, three different causes.",
          }),
        },
      ],
    });
    const id = await t.ask();
    const shown = await t.shown(id);
    expect(shown.state).toBe("nothing");
    expect(shown.task.status).toBe("completed");
    expect(shown.versions[0]?.finding).toContain("three different causes");
    expect(t.eventsOf(id, "gate.opened")).toEqual([]);
    const { out } = await t.ok("improve", "show", id);
    expect(out).toContain("nothing in common");
    // Its evidence is used up.
    expect((await t.ok("improve")).out).toContain("no candidate");
  });

  it("is refused by every other start", async () => {
    const t = await proposalFactory(temp, { rules: [] });
    const run = await t.command("run", "Look", "--stage", "propose");
    expect(run.code).not.toBe(0);
    expect(run.err).toContain("which only ofs improve and a loop");
  });

  it("says what a factory without the stage needs", async () => {
    const t = await proposalFactory(temp, {
      rules: [],
      prepare: (dir) =>
        writeFileSync(
          join(dir, "factory.yaml"),
          `schemaVersion: "0.2.0"\nname: proposes\ncodeForges: [github]\nrepositories:\n  - { owner: example, name: demo-app }\nworkerDefaults: { model: test-model }\nblueprint:\n  worker: foreman\n  start: { to: implement }\n  stages:\n    implement: { worker: implementer, prompt: Do it., outputs: Words., to: end }\n`,
        ),
    });
    const r = await t.command("improve");
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("x-ofs.proposeChange");
  });
});

describe.concurrent("the answer to a proposal", () => {
  it("starts one task with the request, and each names the other (AC2)", async () => {
    const t = await proposalFactory(temp, { rules: [PROPOSES, IMPLEMENTS] });
    const id = await t.ask();
    const gate = await t.gateOf(id);
    const before = t.tasks().length;
    const { out } = await t.ok("answer", gate, "approve");
    const approved = present(
      t.eventsOf(id, "improvement.approved")[0],
      "the approval",
    ).payload;
    expect(out).toContain(`started task ${approved.task}`);
    expect(approved.changed).toBe(false);
    expect(t.tasks()).toHaveLength(before + 1);
    const created = present(
      t.eventsOf(approved.task, "task.created")[0],
      "the new task",
    ).payload;
    expect(created.request).toBe(
      "Tell the implementer to write the count first.",
    );
    expect(created.name).toBe("Count the ledger before it is read");
    expect(t.eventsOf(approved.task, "task.from_proposal")[0]?.payload).toEqual(
      { proposal: id, log: expect.stringContaining(SECRET) },
    );
    // A second click finds the gate answered.
    const again = await t.command("answer", gate, "approve");
    expect(again.code).not.toBe(0);
    expect(again.err).toContain("already answered");
    expect(t.tasks()).toHaveLength(before + 1);
    const flying = await t.shown(id);
    expect(flying.state).toBe("in-flight");
    // It can be neither answered nor dismissed now, so the refusal of a second does not say so.
    const second = await t.command("improve", "--pattern", flying.asked.group);
    expect(second.code).toBe(2);
    expect(second.err).toContain(`ofs improve show ${id} says where it stands`);
    expect(second.err).not.toMatch(/answer|dismiss/);
    expect((await t.ok("improve", "show", id)).out).toContain("in-flight");
    await t.ok("start", "--drain");
    const done = await t.shown(id);
    expect(done.state).toBe("completed");
    expect(done.task.status).toBe("completed");
    expect((await t.ok("improve")).out).toContain("no candidate");
    // Nothing of the log reached the remote or the forge.
    expect(
      t.log(approved.task).some((e) => e.type === "deliver.pull_request"),
    ).toBe(true);
    expect(JSON.stringify(t.gh.calls())).not.toContain("Norling");
  });

  it("starts one task for two approvals at once", async () => {
    const t = await proposalFactory(temp, { rules: [PROPOSES] });
    const id = await t.ask();
    const gate = await t.gateOf(id);
    const before = t.tasks().length;
    const both = await Promise.all([
      t.command("answer", gate, "approve", "--no-run"),
      t.command("answer", gate, "approve", "--no-run"),
    ]);
    expect(both.map((r) => r.code).filter((code) => code === 0)).toHaveLength(
      1,
    );
    expect(t.tasks()).toHaveLength(before + 1);
    expect(t.eventsOf(id, "gate.answered")).toHaveLength(1);
    expect(t.eventsOf(id, "gate.answer_rejected")).toHaveLength(1);
  });

  it("stays open when the task cannot be started, and can be given again", async () => {
    const t = await proposalFactory(temp, { rules: [PROPOSES] });
    const id = await t.ask();
    const gate = await t.gateOf(id);
    const before = t.tasks().length;
    const file = join(t.dir, "factory.yaml");
    const good = readFileSync(file, "utf8");
    writeFileSync(file, "name: proposes\n");
    const refused = await t.command("answer", gate, "approve");
    expect(refused.code).not.toBe(0);
    expect((await t.shown(id)).state).toBe("waiting");
    expect(t.tasks()).toHaveLength(before);
    writeFileSync(file, good);
    await t.ok("answer", gate, "approve", "--no-run");
    expect(t.tasks()).toHaveLength(before + 1);
  });

  it("keeps the proposed request beside the changed one (AC3)", async () => {
    const t = await proposalFactory(temp, { rules: [PROPOSES] });
    const id = await t.ask();
    const file = join(temp("words"), "request.md");
    writeFileSync(file, "Write the count first, and say so in the prompt.\n");
    const gate = await t.gateOf(id);
    await t.ok("answer", gate, "approve", "--request", file, "--no-run");
    const shown = await t.shown(id);
    expect(shown.approved).toMatchObject({
      changed: true,
      request: "Write the count first, and say so in the prompt.",
    });
    expect(shown.versions[0]?.request).toBe(
      "Tell the implementer to write the count first.",
    );
    const task = present(shown.change, "the new task").task;
    expect(task.request).toBe(
      "Write the count first, and say so in the prompt.",
    );
  });
});

describe.concurrent("an answer that starts no task", () => {
  it("is a note the same agent answers with a new version (AC4)", async () => {
    const t = await proposalFactory(temp, {
      rules: [
        {
          kind: "stage",
          stage: "propose",
          visit: 2,
          reply: proposes({ request: "Say it in the worker's file." }),
        },
        PROPOSES,
      ],
    });
    const id = await t.ask();
    const first = await t.gateOf(id);
    const bare = await t.command("answer", first, "send-back");
    expect(bare.err).toContain("send-back needs a note");
    await t.ok("answer", first, "send-back", "--text", "Look at the worker.");
    const shown = await t.shown(id);
    expect(shown.state).toBe("waiting");
    expect(shown.versions.map((v) => v.request)).toEqual([
      "Tell the implementer to write the count first.",
      "Say it in the worker's file.",
    ]);
    const turns = t.read((store) => store.turns(id));
    expect(turns).toHaveLength(2);
    expect(turns[1]?.prompt).toContain("Look at the worker.");
    expect(turns[1]?.resumed).toBe(true);
    expect(turns[1]?.sessionId).toBe(turns[0]?.sessionId);
  });

  it("is a reason the agent of the next proposal is given (AC5)", async () => {
    const t = await proposalFactory(temp, { rules: [PROPOSES] });
    const id = await t.ask();
    const bare = await t.command("improve", "dismiss", id);
    expect(bare.err).toContain("reject needs a reason");
    await t.ok("improve", "dismiss", id, "--reason", "The count is right.");
    const shown = await t.shown(id);
    expect(shown.state).toBe("rejected");
    expect(shown.task.status).toBe("completed");
    expect(shown.change).toBeUndefined();
    expect((await t.ok("improve")).out).toContain("no candidate");
    await t.failed(2);
    await t.failed(1);
    const next = await t.ask();
    expect(next).not.toBe(id);
    const prompt = t.read((store) => store.turns(next)[0]?.prompt);
    expect(prompt).toContain("Reason: The count is right.");
  });

  it("starts nothing for something to do on this machine", async () => {
    const t = await proposalFactory(temp, {
      rules: [
        {
          kind: "stage",
          stage: "propose",
          reply: proposes({ kind: "machine", request: "Run: npm login" }),
        },
      ],
    });
    const id = await t.ask();
    const before = t.tasks().length;
    const gate = await t.gateOf(id);
    const file = join(temp("words"), "request.md");
    writeFileSync(file, "Something else\n");
    const edited = await t.command(
      "answer",
      gate,
      "approve",
      "--request",
      file,
    );
    expect(edited.err).toContain("takes no request");
    await t.ok("answer", gate, "approve");
    expect((await t.shown(id)).state).toBe("done");
    expect(t.tasks()).toHaveLength(before);
  });

  it("is a person's: a delegate and an agent are refused (AC6)", async () => {
    const t = await proposalFactory(temp, { rules: [PROPOSES] });
    const id = await t.ask();
    const gate = await t.gateOf(id);
    updateConfig(t.env, (config) => {
      config.delegates = {
        helper: { gates: [{ factory: "proposes", gate: "proposal" }] },
      };
    });
    const answer = ["answer", gate, "approve", "--as", "helper"];
    const delegate = await t.command(...answer);
    expect(delegate.code).not.toBe(0);
    expect(delegate.err).toContain("only a person");
    const file = join(temp("words"), "request.md");
    writeFileSync(file, "Something else\n");
    const edited = await t.command(...answer, "--request", file);
    expect(edited.err).toContain("only a person approves");
    expect(t.eventsOf(id, "gate.answered")).toEqual([]);
    const runtime = openRuntime({
      env: { ...t.env, OFS_AGENT_SESSION: "1" },
    });
    try {
      expect(() =>
        answerGate(runtime, gate, { choice: "reject", text: "no" }),
      ).toThrow("refusing to answer a gate");
    } finally {
      await runtime.close();
    }
    expect((await t.shown(id)).state).toBe("waiting");
  });
});

describe.concurrent("a proposal beside another, or at another gate", () => {
  it("is refused while a proposal on a group that shares its problems is open", async () => {
    const t = await proposalFactory(temp, { rules: [PROPOSES] });
    const id = await t.ask();
    const { asked } = await t.shown(id);
    await t.ok("improve", "dismiss", id, "--reason", "Not now.");
    await t.failed(2);
    await t.failed(1);
    const { out } = await t.ok("improve", "--report", "--json");
    const report: { patterns: { id: string; eventIds: string[] }[] } =
      JSON.parse(out);
    const group = present(report.patterns[0], "the pattern");
    expect(group.id).toBe(asked.group);
    // An open one on the roll-up the group is a member of, as its log says it.
    const other = JSON.parse(
      (await t.ok("run", "Look", "--detach", "--json")).out,
    );
    const runtime = openRuntime({ env: t.env });
    try {
      const [entry] = runtime.config().factories;
      runtime.store(present(entry, "the factory")).append(
        other.task.id,
        [
          newEvent("improvement.asked", {
            ...asked,
            group: "p-00000000",
            evidence: group.eventIds,
          }),
        ],
        { runId: rootRunId(other.task.id) },
      );
    } finally {
      await runtime.close();
    }
    const second = await t.command("improve", "--pattern", group.id);
    expect(second.code).toBe(2);
    expect(second.err).toContain(other.task.id);
  });

  it("is not asked of a person whose proposing task waits at another gate", async () => {
    const t = await proposalFactory(temp, {
      rules: [PROPOSES],
      prepare: (dir) => {
        const file = join(dir, "factory.yaml");
        const yaml = readFileSync(file, "utf8");
        expect(yaml).toContain("maxVisits: 10");
        writeFileSync(
          file,
          yaml.replace(
            "maxVisits: 10",
            "maxVisits: 1\n        atVisitLimit: { gate: true, accept: end }",
          ),
        );
      },
    });
    const id = await t.ask();
    const gate = await t.gateOf(id);
    await t.ok("answer", gate, "send-back", "--text", "Again.");
    const shown = await t.shown(id);
    expect(shown.state).toBe("waiting");
    expect(shown.gateId).toBeUndefined();
    const { out } = await t.ok("improve", "show", id);
    expect(out).toContain("waits for you at another gate: ofs show");
    expect(out).not.toContain("ofs answer");
    const dismissed = await t.command(
      "improve",
      "dismiss",
      id,
      "--reason",
      "No.",
    );
    expect(dismissed.err).toContain("waits at another gate");
  });
});
