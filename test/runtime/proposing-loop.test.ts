/**
 * A loop that has improvements proposed (docs/improve.md, "Loops that start tasks"): an automation
 * that watches the log and starts at the stage with `x-ofs.proposeChange`. The two files a new
 * factory has are read as they are shipped; the clock is moved by hand and the agent is scripted.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { FakeRule } from "../../src/exec/fake-agent.js";
import { present, useTemp } from "./helpers.js";
import { loopFile, SECRET } from "./loop-kit.js";
import { proposalFactory, proposes } from "./proposal-kit.js";

const temp = useTemp("file");
const PROPOSES: FakeRule = {
  kind: "stage",
  stage: "propose",
  reply: proposes(),
};

const shipped = (factory: string, name: string) =>
  readFileSync(
    new URL(
      `../../${factory}/automations/${name}/automation.md`,
      import.meta.url,
    ),
    "utf8",
  );
const REPEATED = shipped("examples/sample-factory", "repeated-problems");

/** The factory of the proposal tests with one automation, whose first look armed it. */
function factoryWith(text: string) {
  return proposalFactory(temp, {
    rules: [PROPOSES],
    automations: { "repeated-problems": text },
  });
}
const on = (text: string) => text.replace("enabled: false", "enabled: true");

it("both loops of a new factory are off, and those of this repository are the same files", () => {
  for (const name of ["repeated-problems", "failed-grades"]) {
    const text = shipped("examples/sample-factory", name);
    expect(text).toContain("\nenabled: false\n");
    expect(shipped("factory", name)).toBe(text);
  }
});

it("starts nothing while it is off", async () => {
  const t = await factoryWith(REPEATED);
  await t.look(1);
  expect(t.started()).toEqual([]);
});

it("has one proposal wait for the person, whose task names the loop, and none for the same again (AC7)", async () => {
  const t = await factoryWith(on(REPEATED));
  // A second problem at the same time waits for the first to be answered.
  await t.failed(2, "types");
  await t.failed(1, "types");
  await t.look(1);
  const [task, ...more] = t.started();
  expect(more).toEqual([]);
  const { taskId, trigger, request } = present(task, "the proposing task");
  expect(trigger).toMatchObject({
    automation: "repeated-problems",
    loop: "self-improvement",
  });
  expect(trigger.evidence).toHaveLength(3);
  expect(request).toMatch(/^A problem came back in several finished tasks\./);
  expect(request).toContain(`  > ${SECRET}`);

  const proposal = await t.shown(taskId);
  expect(proposal.state).toBe("waiting");
  expect(proposal.asked).toMatchObject({ by: "runtime", channel: "poll" });
  expect((await t.command("show", taskId)).out).toContain(
    "automation repeated-problems (self-improvement loop)",
  );
  await t.look(1);
  expect(t.started()).toHaveLength(1);
  expect(t.lastPoll("repeated-problems").held).toHaveLength(1);

  await t.ok(
    "answer",
    present(proposal.gateId, "its gate"),
    "reject",
    "--text",
    "No.",
  );
  await t.look(1);
  const [, second, ...rest] = t.started();
  expect(rest).toEqual([]);
  expect(
    (await t.shown(present(second, "the next one").taskId)).asked.group,
  ).not.toBe(proposal.asked.group);
});

it("does not propose again what a person asked for: open is refused, answered is not counted", async () => {
  const t = await factoryWith(on(REPEATED));
  const id = await t.ask();
  await t.look(1);
  expect(t.started()).toEqual([]);
  expect(t.lastPoll("repeated-problems").refused).toMatchObject([
    { reason: expect.stringContaining(`proposal ${id} on `) },
  ]);
  await t.ok("answer", await t.gateOf(id), "reject", "--text", "Known.");
  await t.look(1);
  expect(t.started()).toEqual([]);
  expect(t.lastPoll("repeated-problems").items).toBe(0);
});

it("keeps to the older proposals too: open is refused, dismissed is not counted", async () => {
  const t = await factoryWith(on(REPEATED));
  const { out } = await t.ok("improve", "--report", "--json");
  const report: { patterns: { id: string; eventIds: string[] }[] } =
    JSON.parse(out);
  const pattern = present(report.patterns[0], "the pattern");
  const id = `${pattern.id}-1`;
  const { dir } = t.read((store) => store.paths);
  mkdirSync(join(dir, "improve", id), { recursive: true });
  const write = (state: string) =>
    writeFileSync(
      join(dir, "improve", id, "proposal.json"),
      JSON.stringify({
        id,
        createdAt: "2026-03-04T09:00:00.000Z",
        mode: "patch",
        state,
        pattern,
      }),
    );
  write("open");
  await t.look(1);
  expect(t.started()).toEqual([]);
  expect(t.lastPoll("repeated-problems").refused).toMatchObject([
    { reason: expect.stringContaining(`proposal ${id} on `) },
  ]);
  write("dismissed");
  await t.look(1);
  expect(t.started()).toEqual([]);
  expect(t.lastPoll("repeated-problems").items).toBe(0);
});

it("is for a loop that watches the log: a command's item is refused at that stage", async () => {
  // A script of the factory: the shell of a command, and how it quotes, differs by system.
  const text = loopFile(
    "    run: node list.mjs\n",
    "enabled: true\nstage: propose\n",
  );
  const t = await proposalFactory(temp, {
    rules: [PROPOSES],
    automations: { "repeated-problems": text },
    prepare: (dir) =>
      writeFileSync(
        join(dir, "list.mjs"),
        `console.log(JSON.stringify({ key: "one", request: "Do it" }));\n`,
      ),
  });
  await t.look();
  expect(t.started()).toEqual([]);
  expect(t.lastPoll("repeated-problems").refused).toMatchObject([
    { reason: expect.stringContaining("a loop with x-ofs.poll.watch") },
  ]);
});

it("is for a loop: an automation that does not say it is one is refused at that stage", async () => {
  const unnamed = on(REPEATED).replace("  loop: self-improvement\n", "");
  const t = await factoryWith(unnamed.replace("enabled: true\n", ""));
  await t.look(1);
  expect(t.started()).toEqual([]);
  expect(t.lastPoll("repeated-problems").refused).toMatchObject([
    { reason: expect.stringContaining("a loop with x-ofs.poll.watch") },
  ]);
});
