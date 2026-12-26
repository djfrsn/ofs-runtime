/**
 * The loop that has merged changes checked (docs/review.md, "An agent that checks after the
 * merge"): off it starts nothing; on, every landed change of high risk and the same one in so many
 * of the others, each once, one at a time. The clock is moved by hand.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { JsonObject } from "../../src/model/types.js";
import { gateIdFrom, gitIn, taskIdFrom, useTemp } from "./helpers.js";
import { checker, qaCheckHome, REQUEST, returns } from "./qa-check-kit.js";

const temp = useTemp();
const MINUTES = 60_000;
/** So many that no task of a test is the one in them. */
const NEVER = 1_000_000_000;

const automation = (enabled: boolean, landed: string) => `---
enabled: ${enabled}
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/5 * * * *"
x-ofs:
  loop: qa
  poll:
    landed: ${landed}
    maxOpen: 1
---
Checks what landed.
`;

async function watched(enabled: boolean, landed: string, risk?: JsonObject) {
  let at = Date.parse("2026-03-04T10:00:30Z");
  const h = await qaCheckHome(temp, {
    rules: [checker(returns())],
    files: {
      "automations/qa-after-merge/automation.md": automation(enabled, landed),
    },
    ...(risk !== undefined && { risk }),
    now: () => at,
  });
  // The first look arms the trigger: nothing is due before 10:05.
  await h.ok("start", "--drain");
  return {
    ...h,
    /** A task whose change lands a second after the one before. */
    finished: () => {
      at += 1000;
      return h.finished();
    },
    /** The next time the schedule comes. */
    look: () => {
      at += 5 * MINUTES;
      return h.ok("start", "--drain");
    },
    /** What was asked to be checked, oldest first. */
    asked: () =>
      h.read((store) =>
        store.factoryEventsOf(["qa.asked"]).map(({ payload }) => payload),
      ),
  };
}

const HIGH: JsonObject = { rules: [{ tier: "high", paths: ["src/**"] }] };

describe("the loop that checks what landed (AC7)", () => {
  it("starts nothing while it is switched off", async () => {
    const h = await watched(false, "{ oneIn: 1 }");
    await h.finished();
    await h.look();
    await h.look();
    expect(h.asked()).toEqual([]);
    expect(h.tasks()).toHaveLength(1);
  });

  it("checks every landed change of high risk once, one at a time", async () => {
    const h = await watched(true, `{ oneIn: ${NEVER} }`, HIGH);
    const first = await h.finished();
    const second = await h.finished();
    await h.look();
    expect(h.asked().map(({ task }) => task)).toEqual([first]);
    expect(h.asked()[0]).toMatchObject({ by: "runtime", channel: "poll" });
    const [check] = await h.checks(first);
    expect(check).toMatchObject({ cycle: 1, result: "returned" });
    await h.look();
    expect(h.asked().map(({ task }) => task)).toEqual([first, second]);
    // Neither again, nor the checks themselves, which have landed nothing.
    await h.look();
    await h.look();
    expect(h.asked()).toHaveLength(2);
    expect(h.tasks()).toHaveLength(4);
  });

  it("checks the same one in so many of the others, by the task's id", async () => {
    const h = await watched(true, "{ oneIn: 2 }");
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push(await h.finished());
    for (let i = 0; i < 5; i++) await h.look();
    const sampled = ids.filter(
      (id) =>
        createHash("sha256").update(id).digest().readUInt32BE(0) % 2 === 0,
    );
    expect(h.asked().map(({ task }) => task)).toEqual(sampled);
  });

  it("checks a change that landed before its task was cancelled", async () => {
    const h = await watched(true, "{ oneIn: 1 }");
    const id = taskIdFrom(await h.atGate());
    await h.ok("cancel", id, "--reason", "nobody answers");
    await h.look();
    expect(h.asked().map(({ task }) => task)).toEqual([id]);
  });

  it("leaves out a task that landed nothing, and one a person had checked", async () => {
    const h = await watched(true, "{ oneIn: 1 }");
    // Stopped before it did anything.
    await h.ok("run", REQUEST, "--detach");
    const open = h.tasks()[0];
    await h.ok("cancel", open?.id ?? "", "--reason", "not needed");
    const landed = await h.finished();
    await h.checked(landed);
    await h.look();
    await h.look();
    expect(h.asked().map(({ task }) => task)).toEqual([landed]);
  });

  it("checks what the next round of a task landed, once, though the first was checked", async () => {
    const h = await watched(true, "{ oneIn: 1 }");
    const id = await h.finished();
    await h.look();
    await h.look();
    expect(h.asked()).toHaveLength(1);
    // The remote the new round starts from, with the change on it.
    const origin = join(temp("origin"), "app.git");
    gitIn(h.repo, "clone", "-q", "--bare", h.repo, origin);
    gitIn(h.repo, "push", "-q", origin, `ofs/${id}:main`);
    gitIn(h.repo, "remote", "set-url", "origin", origin);
    const again = await h.ok(
      "reopen",
      id,
      "--reason",
      "It breaks on Windows.",
      "--from",
      "land",
    );
    // While the round goes on nothing is checked.
    await h.look();
    expect(h.asked()).toHaveLength(1);
    await h.ok("answer", gateIdFrom(again), "approve");
    await h.look();
    await h.look();
    expect(h.asked().map(({ task }) => task)).toEqual([id, id]);
    const keys = h.read((store) => store.startedBy("qa-after-merge"));
    expect(keys.map(({ trigger }) => trigger.key).toSorted()).toEqual([
      id,
      `${id}#2`,
    ]);
  });

  it("does not check the commit of an earlier round for one that landed without a commit", async () => {
    const h = await watched(true, "{ oneIn: 1 }");
    const id = await h.finished();
    await h.look();
    expect(h.asked()).toHaveLength(1);
    const why = ["--reason", "It breaks on Windows.", "--from", "land"];
    await h.ok("reopen", id, ...why, "--no-run");
    await h.ok("cancel", id, "--reason", "done by hand");
    await h.ok("note", id, "merged it by hand", "--kind", "merge");
    await h.look();
    await h.look();
    expect(h.asked()).toHaveLength(1);
    const refused = await h.run("qa", "check", id);
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain("--commit <sha>");
  });

  it("says which round's change is checked while the log has no landing of the present one", async () => {
    const h = await watched(true, "{ oneIn: 1 }");
    const id = await h.finished();
    await h.look();
    const why = ["--reason", "It breaks on Windows.", "--from", "land"];
    await h.ok("reopen", id, ...why, "--no-run");
    await h.ok("cancel", id, "--reason", "done by hand");
    expect(await h.ok("qa", "check", id)).toContain("round 1 landed it");
    const [first, second] = h.asked();
    expect(second?.commit).toBe(first?.commit);
  });
});
