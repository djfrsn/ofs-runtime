/**
 * `ofs autonomy replay` (AC9): over the fixture home's past tasks it gives the same results and
 * deciding rules twice and asks no model; with `--judge` it asks again.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseDocument } from "yaml";
import type { ReplayRow } from "../../src/autonomy/replay.js";
import type { JsonObject } from "../../src/model/types.js";
import { cli, useTemp } from "../runtime/helpers.js";
import { FIXTURE_HOOK_MS, makeFixture, type Fixture } from "../ui/helpers.js";
import {
  agents,
  logEvents,
  ofType,
  POLICY,
  runToGate,
  setUp,
  writePolicy,
} from "./helpers.js";

const temp = useTemp();

describe("over the fixture home", () => {
  let fixture: Fixture;
  let storefront: string;

  beforeAll(async () => {
    fixture = await makeFixture();
    storefront = join(fixture.manifest.home, "../factories/storefront");
    writePolicy(storefront, POLICY);
  }, FIXTURE_HOOK_MS);
  afterAll(() => fixture.cleanup());

  /** Gives the storefront's `ship` gate a policy with these steps. */
  function setPolicy(steps: JsonObject): void {
    const file = join(storefront, "factory.yaml");
    const doc = parseDocument(readFileSync(file, "utf8"));
    const gate = "blueprint.stages.implement.gates.ship.x-ofs".split(".");
    doc.setIn([...gate, "rework"], ["reject"]);
    doc.setIn([...gate, "autonomy"], { judge: "no-person-needed", ...steps });
    writeFileSync(file, doc.toString());
  }

  async function replay(): Promise<ReplayRow[]> {
    const by = agents();
    const out = await cli(
      ["autonomy", "replay", "--factory", storefront, "--json"],
      { home: fixture.manifest.home, driverFactory: by.driver.factory },
    );
    expect(out.code, out.err).toBe(0);
    expect(by.driver.calls(), "no model is asked").toEqual([]);
    return JSON.parse(out.out);
  }

  it("says the same twice, with the rule that decides for each task", async () => {
    setPolicy({
      require: ["checks-passed-first-run", "no-rework"],
      never: [{ minDiffLines: 0 }],
    });
    const first = await replay();
    expect(await replay()).toEqual(first);
    const rules = new Map(first.map((r) => [r.taskId, r.decided?.rule]));
    expect(rules.get(fixture.manifest.tasks["completed"] ?? "")).toBe("rule 1");
    expect(new Set(rules.values())).toContain("no-rework");
    expect(first.every((r) => r.result === "person")).toBe(true);
  });

  it("leaves a task to the judge when neither step decides", async () => {
    setPolicy({});
    const rows = await replay();
    expect(rows.length).toBeGreaterThan(1);
    expect(await replay()).toEqual(rows);
    expect(rows.map((r) => r.result)).toContain("undecided");
  });
});

describe("a replay of an assessed task", () => {
  it("agrees with the assessment, writes nothing without --judge, and asks again with it", async () => {
    const setup = await setUp(temp);
    const by = agents();
    const { taskId, gateId } = await runToGate(setup, by);
    const replay = async (...flags: string[]): Promise<ReplayRow[]> => {
      const command = ["autonomy", "replay", taskId, "--json", ...flags];
      const out = await cli([...command, "--factory", setup.factory], {
        home: setup.home,
        driverFactory: by.driver.factory,
      });
      expect(out.code, out.err).toBe(0);
      return JSON.parse(out.out);
    };
    // A task that is not finished: its log takes no judge turn from a replay.
    expect((await replay("--judge"))[0]?.result).toBe("undecided");
    await cli(["answer", gateId, "ship"], {
      home: setup.home,
      driverFactory: by.driver.factory,
    });
    const before = await logEvents(setup.home, taskId);
    expect(by.judged()).toHaveLength(3);
    expect((await replay())[0]).toMatchObject({ gateId, result: "undecided" });
    expect(await logEvents(setup.home, taskId)).toEqual(before);
    expect(by.judged()).toHaveLength(3);

    const [asked] = await replay("--judge");
    expect(asked).toMatchObject({
      result: "no-person",
      decided: { step: "judge", rule: "all votes" },
    });
    expect(by.judged()).toHaveLength(6);
    // The judge reads what it read at the gate.
    expect(by.judged()[3]?.prompt).toBe(by.judged()[0]?.prompt);
    const after = await logEvents(setup.home, taskId);
    expect(ofType(after, "autonomy.assessed")).toHaveLength(1);
    expect(ofType(after, "autonomy.voted")).toHaveLength(3);
    const text = await cli(
      ["autonomy", "replay", taskId, "--factory", setup.factory],
      { home: setup.home },
    );
    expect(text.out).toContain("undecided");
  });

  it("without the worktree it takes the diff from the mapped checkout", async () => {
    const setup = await setUp(temp);
    const by = agents();
    const { taskId, gateId } = await runToGate(setup, by);
    const { driverFactory, home } = {
      driverFactory: by.driver.factory,
      home: setup.home,
    };
    await cli(["answer", gateId, "ship"], { home, driverFactory });
    const cleaned = await cli(["clean", taskId, "--force"], { home });
    expect(cleaned.code, cleaned.err).toBe(0);
    const out = await cli(
      ["autonomy", "replay", "--judge", "--factory", setup.factory, "--json"],
      { home, driverFactory },
    );
    const [row]: ReplayRow[] = JSON.parse(out.out);
    expect(row?.result).toBe("no-person");
    expect(by.judged()[3]?.prompt).toBe(by.judged()[0]?.prompt);
  });
});
