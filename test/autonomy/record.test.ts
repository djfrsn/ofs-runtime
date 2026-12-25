/**
 * What becomes of an assessment: a person's answer is its label, the record counts agreement and
 * misses apart, an edited policy starts a new record, and a run that stops between two votes
 * loses none and asks none twice.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDocument } from "yaml";
import type { AutonomyRecord } from "../../src/autonomy/record.js";
import { reply } from "../../src/exec/fake-agent.js";
import { BESIDE } from "../helpers/beside.js";
import { cli, useTemp } from "../runtime/helpers.js";
import {
  agents,
  assessedIn,
  logEvents,
  ofType,
  runToGate,
  setUp,
  writePolicy,
  type Agents,
  type ScriptedVote,
  type Setup,
} from "./helpers.js";

const temp = useTemp("file");

async function records(setup: Setup): Promise<AutonomyRecord> {
  const out = await cli(
    ["autonomy", "record", "--factory", setup.factory, "--json"],
    { home: setup.home },
  );
  expect(out.code, out.err).toBe(0);
  const [record]: AutonomyRecord[] = JSON.parse(out.out);
  if (record === undefined) throw new Error("no record");
  return record;
}

/** Runs a task to its gate with a judge that votes `vote`, and answers it. */
async function answered(
  setup: Setup,
  vote: ScriptedVote,
  answer: "ship" | "rework",
  interactive = true,
): Promise<{ taskId: string; by: Agents }> {
  const by = agents({ votes: [vote] });
  const { taskId, gateId } = await runToGate(setup, by);
  const out = await cli(["answer", gateId, answer], {
    home: setup.home,
    driverFactory: by.driver.factory,
    interactive,
    // Lets a script answer without a terminal; it changes nothing at a terminal.
    env: { OFS_HUMAN_NON_INTERACTIVE: "1" },
  });
  expect(out.code, out.err).toBe(0);
  return { taskId, by };
}

describe("labels and the record (AC7, AC8)", BESIDE, () => {
  it("counts agreement and misses apart, and a miss is a no-person where the person asked for changes", async () => {
    const setup = await setUp(temp);
    await answered(setup, "no-person", "ship");
    const missed = await answered(setup, "no-person", "rework");
    await answered(setup, "person", "ship");
    const record = await records(setup);
    // The gate of the reworked task opened again: rework, so step 1 says a person, unanswered.
    expect(record).toMatchObject({
      n: 3,
      noPerson: 2,
      misses: 1,
      missRate: 0.5,
      agreement: 1 / 3,
      unlabelled: 1,
      void: 0,
      thresholds: { minSamples: 20, maxMissRate: 0.05 },
      meetsThresholds: false,
    });
    expect(record.samples.filter((s) => s.miss)).toEqual([
      expect.objectContaining({
        taskId: missed.taskId,
        result: "no-person",
        label: "person",
      }),
    ]);
    const text = await cli(["autonomy", "record", "--factory", setup.factory], {
      home: setup.home,
    });
    expect(text.out).toContain("agreement: 33.3%");
    expect(text.out).toContain("misses: 1 of 2 said to need no person (50.0%)");
    expect(text.out).toContain(`miss: task ${missed.taskId}`);
  });

  it("reads the label from the answer, not from where the task then went", async () => {
    const setup = await setUp(temp, {
      autonomy: { judge: "no-person-needed" },
      landing: true,
    });
    const { home } = setup;
    let landings = 0;
    const by = agents({
      extra: [
        {
          kind: "stage",
          stage: "land",
          reply: () => {
            landings += 1;
            return reply.done({ landed: landings === 1 ? "no" : "yes" });
          },
        },
        {
          kind: "stage",
          stage: "repair",
          reply: reply.done({ summary: "Repaired." }),
        },
      ],
    });
    const answer = async (gateId: string, choice: string) => {
      const out = await cli(["answer", gateId, choice], {
        home,
        driverFactory: by.driver.factory,
        interactive: true,
      });
      expect(out.code, out.err).toBe(0);
    };

    // Approved, the landing failed, approved again: the second time into a stage it was in.
    const { taskId, gateId } = await runToGate(setup, by);
    await answer(gateId, "ship");
    const again = ofType(await logEvents(home, taskId), "gate.opened").at(-1);
    await answer(again?.payload.gateId ?? "", "ship");
    const edges = ofType(await logEvents(home, taskId), "edge.chosen");
    expect(edges.filter((e) => e.payload.to === "land")).toHaveLength(2);
    expect(await records(setup)).toMatchObject({
      n: 2,
      noPerson: 2,
      misses: 0,
      agreement: 1,
    });

    // Changes asked for, which leads to a stage the task was never in.
    const other = await runToGate(setup, by);
    await answer(other.gateId, "rework");
    const record = await records(setup);
    expect(record).toMatchObject({ n: 3, noPerson: 3, misses: 1 });
    expect(record.samples.filter((s) => s.miss)).toEqual([
      expect.objectContaining({ taskId: other.taskId, label: "person" }),
    ]);
  });

  it("editing the policy voids the record", async () => {
    const setup = await setUp(temp);
    await answered(setup, "no-person", "ship");
    const before = await records(setup);
    expect(before.n).toBe(1);
    writePolicy(setup.factory, "Send every change to a person.");
    const after = await records(setup);
    expect(after).toMatchObject({
      n: 0,
      agreement: null,
      missRate: null,
      void: 1,
    });
    expect(after.policyDigest).not.toBe(before.policyDigest);
  });

  it("changing which answers ask for changes voids the record, and relabels nothing", async () => {
    const setup = await setUp(temp);
    await answered(setup, "no-person", "ship");
    const file = join(setup.factory, "factory.yaml");
    const doc = parseDocument(readFileSync(file, "utf8"));
    const rework = "blueprint.stages.review.gates.ship.x-ofs.rework";
    doc.setIn(rework.split("."), ["rework", "ship"]);
    writeFileSync(file, doc.toString());
    expect(await records(setup)).toMatchObject({ n: 0, misses: 0, void: 1 });
  });

  it("an answer without an interactive terminal is not a label", async () => {
    const setup = await setUp(temp);
    await answered(setup, "no-person", "ship", false);
    expect(await records(setup)).toMatchObject({ n: 0, unlabelled: 1 });
  });
});

describe("a run that stops between two votes", BESIDE, () => {
  it("goes on after the votes the log holds", async () => {
    const setup = await setUp(temp);
    const dying = agents({
      votes: ["no-person", { crash: true, raw: "" }],
    });
    await cli(["run", "Add a greeting.", "--factory", setup.factory], {
      home: setup.home,
      driverFactory: dying.driver.factory,
      runtime: { leaseTtlMs: 50 },
    });
    expect(dying.judged()).toHaveLength(2);
    const [task]: Array<{ id: string }> = JSON.parse(
      (await cli(["tasks", "--json"], { home: setup.home })).out,
    );
    const taskId = task?.id ?? "";
    const stopped = await logEvents(setup.home, taskId);
    expect(ofType(stopped, "autonomy.voted")).toHaveLength(1);
    expect(ofType(stopped, "gate.opened")).toEqual([]);

    await new Promise((r) => setTimeout(r, 80));
    const next = agents({ votes: ["no-person"] });
    const resumed = await cli(["resume", taskId], {
      home: setup.home,
      driverFactory: next.driver.factory,
      runtime: { leaseTtlMs: 50 },
    });
    expect(resumed.code, resumed.err).toBe(0);
    expect(next.judged()).toHaveLength(2);
    const assessed = await assessedIn(setup.home, taskId);
    expect(assessed.result).toBe("no-person");
    expect(assessed.votes.map((v) => v.vote)).toEqual([1, 2, 3]);
    const events = await logEvents(setup.home, taskId);
    expect(assessed.votes.map((v) => v.sessionKey)).toEqual(
      ofType(events, "autonomy.voted").map((e) => e.payload.sessionKey),
    );
    expect((await cli(["verify", taskId], { home: setup.home })).code).toBe(0);
  });
});
