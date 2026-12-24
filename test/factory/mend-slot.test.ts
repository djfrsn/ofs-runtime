/**
 * How a mend task makes new landings wait: `factory/land/mend.mjs` with the slot of a direct
 * landing (`direct.mjs`). And the strategies that ship beside it.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { SLOT_HELD } from "../../factory/land/direct.mjs";
import { HOLDER } from "../../factory/land/mend.mjs";
import { commitAt, requires, runOf } from "./mend-forge.js";
import {
  LAND,
  makeMending,
  type Mending,
  REVERT,
  STRATEGIES,
  TASK,
} from "./mend-setup.js";

const DIRECT = { LAND_BY: "direct" };

let m: Mending;
beforeEach(() => {
  m = makeMending();
});
afterEach(() => {
  m.cleanUp();
});

const holder = () =>
  z
    .object({ pid: z.number(), task: z.string() })
    .parse(JSON.parse(readFileSync(m.at.slot, "utf8")));

describe("mend.mjs and the landing slot", () => {
  it("holds the slot of a direct landing until its own landing is done", async () => {
    // No commit proves this revert, so its landing runs a check that is not the mending's.
    const { red } = m.buried();
    const other = m.at.task("other", { "mine.txt": "o\n" });
    const r = m.run(red, { ...DIRECT, ...REVERT });
    expect(r.result, r.err).toBe("revert");
    expect(holder()).toEqual({ pid: HOLDER, task: TASK });

    // The command has ended and another task's landing still waits.
    const waits = await m.at.run(other);
    expect(waits.outputs?.waiting).toBe(`${SLOT_HELD} (task ${TASK})`);

    // Its own landing takes the slot over. One that fails holds it again.
    const own = { ...DIRECT, LAND_BASE: "main" };
    const fails = { ...own, LAND_CHECK: 'node -e "process.exit(1)"' };
    const failed = m.run(red, fails, ["land"]);
    expect(failed.result, failed.err).toBe("failed");
    expect(holder()).toEqual({ pid: HOLDER, task: TASK });
    // Also when the hold was lost before that landing.
    rmSync(m.at.slot);
    expect(m.run(red, fails, ["land"]).result).toBe("failed");
    expect(holder()).toEqual({ pid: HOLDER, task: TASK });
    const landed = m.run(red, own, ["land"]);
    expect(landed.result, landed.err).toBe("merged");
    expect(m.at.tip()).toBe(landed.commit);
    expect(existsSync(m.at.slot)).toBe(false);
  });

  it("waits for a landing that is under way, and gives back only its own hold", () => {
    const red = m.broken();
    expect(m.run(red, DIRECT).result).toBe("ask");
    expect(m.run(red, {}, ["release"]).out).toContain("landings go on");
    expect(existsSync(m.at.slot)).toBe(false);

    const busy = { pid: process.pid, at: Date.now(), task: "t-other1" };
    writeFileSync(m.at.slot, JSON.stringify(busy));
    expect(m.run(red, DIRECT)).toMatchObject({
      code: 75,
      waiting: "mend: another change is landing (task t-other1)",
    });
    expect(m.run(red, {}, ["release"]).out).toBe("");
    expect(holder()).toEqual({ pid: busy.pid, task: busy.task });
  });

  it("gives the slot back when nothing is left to land", () => {
    const red = m.breaks();
    m.gh.script([requires(), commitAt(red, [{}]), runOf(red, 1, "success")]);
    expect(m.run(red, DIRECT).result).toBe("flaky");
    expect(existsSync(m.at.slot)).toBe(false);
  });
});

describe("the strategies beside mend.mjs", () => {
  it.each(Object.entries(STRATEGIES))(
    "answers %s for any facts, in under 40 lines that state the contract",
    (word, name) => {
      const file = join(LAND, name);
      for (const facts of ["{}", "", '{"revert":{"applies":true}}']) {
        const ran = spawnSync(process.execPath, [file], {
          input: facts,
          encoding: "utf8",
        });
        expect(ran.status).toBe(0);
        expect(ran.stdout.trim()).toBe(word);
      }
      const text = readFileSync(file, "utf8");
      expect(text.split("\n").length).toBeLessThan(40);
      expect(text).toContain("on standard input");
      expect(text).toMatch(/counts as `ask`/);
    },
  );
});
