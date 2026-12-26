// @module-tag protection
/**
 * A delivery check that fails when the stage it sends the task back to is at its visit limit
 * (docs/delivery.md): the stage's gate opens without an answer that accepts, or the task fails as it
 * always did, and one `ofs retry` then is one round of the whole loop. The scripted agent, a fake
 * `gh` and a local bare repository as the remote: no network, no model.
 */
import { describe, expect, it } from "vitest";
import { factoryPaths } from "../../src/exec/home.js";
import { BESIDE } from "../helpers/beside.js";
import { logOf } from "./deliver-sync-setup.js";
import { cli, useTemp } from "./helpers.js";
import {
  answer,
  completed,
  conflicting,
  entries,
  failure,
  GATE,
  gatesOf,
  ONCE,
  start,
} from "./target-round-setup.js";
import { tamper } from "./verify-helpers.js";

const temp = useTemp("file");

const ROUND = ["implement 2", "review 2", "deliver 2", "verify 1"];

describe("a stage that asks at its limit", BESIDE, () => {
  it("opens the gate with the failed check, and no answer accepts", async () => {
    const s = await conflicting(temp, [], {
      limits: { ...ONCE, implement: `{ maxVisits: 1, ${GATE} }` },
      failingChecks: [1],
    });
    const id = await start(s);
    const [gate] = gatesOf(logOf(s, id));
    expect(gate?.stage).toBe("deliver");
    expect(gate?.payload.answers).toEqual(["again", "stop"]);
    expect(gate?.payload.prompt).toContain(
      "The delivery at deliver sent the task back to implement: check check failed: `node ",
    );
    expect(gate?.payload.presented).toContain("test 7 of the suite is red");
    expect((await answer(s, "accept")).code).not.toBe(0);

    // One more round: the repair is in the prompt, and the others pass their own limits.
    await answer(s, "again");
    const events = logOf(s, id);
    expect(entries(events).slice(3)).toEqual(ROUND);
    const repair = s.drivers
      .calls()
      .findLast((c) => c.meta.stage === "implement");
    expect(repair?.prompt).toContain("test 7 of the suite is red");
    expect(completed(events)).toBe(true);
    expect((await cli(["verify", id], s.opts)).code).toBe(0);
  });
});

describe("a stage that does not", BESIDE, () => {
  const limits = { ...ONCE, implement: "{ maxVisits: 1 }" };

  it("fails the task with the reason it always gave; one retry is one whole round, and a second is stopped", async () => {
    const s = await conflicting(temp, [], { limits, failingChecks: [1, 2] });
    const id = await start(s);
    expect(gatesOf(logOf(s, id))).toEqual([]);
    expect(failure(logOf(s, id))).toBe(
      "stage implement would be entered a 2nd time (maxVisits 1)",
    );
    await cli(["retry", id], s.opts);
    const events = logOf(s, id);
    expect(entries(events).slice(3)).toEqual(ROUND.slice(0, 3));
    expect(failure(events)).toBe(
      "stage implement would be entered a 3rd time (maxVisits 1)",
    );
    const log = await cli(["log", id], s.opts);
    expect(log.out).toContain("visit review #2 of 1, allowed by the retry");
  });

  it("counts the entry also when the target's new commits are in the work", async () => {
    const s = await conflicting(temp, [1], { limits, failingChecks: [1] });
    const events = logOf(s, await start(s));
    expect(entries(events).slice(3)).toEqual([
      "implement 2*",
      "review 2*",
      "deliver 2*",
    ]);
    expect(failure(events)).toBe(
      "stage implement would be entered a 3rd time (maxVisits 1, which counts 2: the others were rounds the target caused or came before the task was opened again)",
    );
  });

  it("goes on in a log written before a return was recorded, which reads the same", async () => {
    const s = await conflicting(temp, [], { limits, failingChecks: [1] });
    const id = await start(s);
    const factory = { name: "sync-factory", root: s.factory };
    const { stateDb } = factoryPaths(factory, { OFS_HOME: s.home });
    tamper(stateDb, [
      "DROP TRIGGER events_no_update",
      "UPDATE events SET body = json_remove(body, '$.payload.rework') WHERE type = 'output.rejected'",
    ]);
    const old = logOf(s, id);
    expect(JSON.stringify(old)).not.toContain('"rework":');
    expect((await cli(["verify", id], s.opts)).code).toBe(0);
    await cli(["retry", id], s.opts);
    const events = logOf(s, id);
    expect(events.slice(0, old.length)).toEqual(old);
    expect(entries(events).slice(3)).toEqual(ROUND);
    expect(completed(events)).toBe(true);
  });
});
