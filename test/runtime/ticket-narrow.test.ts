/**
 * The commands that narrow their work to one task, given that task by its **ticket key**
 * (decision D-key-2): `ofs show --times`, `ofs improve --task` in both of its forms (the report
 * and a proposal), and what `ofs run` takes as a key.
 *
 * The key in every reader is in `ticket-key.test.ts`; the task's branch in
 * `ticket-branch.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { registerFactory } from "../../src/registry/registry.js";
import {
  parseJson,
  personEnv,
  present,
  useTemp,
  writeFactory,
} from "./helpers.js";
import { KEY, scratchHome, startKeyed, stateDbOf } from "./ticket-helpers.js";
import { tamper } from "./verify-helpers.js";

const temp = useTemp();

/** `ofs improve --report --json`: the signals it counted, the task it is of, and its patterns. */
const Report = z.looseObject({
  task: z.string().optional(),
  signals: z.number(),
  excluded: z.looseObject({ otherTasks: z.number() }),
  patterns: z.array(z.looseObject({ id: z.string(), candidate: z.boolean() })),
});

const ShownTask = z.looseObject({
  id: z.string(),
  ticket: z.string().optional(),
});

const scratch = (prefix: string) => scratchHome(temp, prefix);
const start = startKeyed;

describe("the commands that narrow by a task", () => {
  it("names the key in the header of ofs show --times, in text and in JSON", async () => {
    const s = await scratch("times");
    const taskId = await start(s, "the slice", KEY);
    const times = await s.run(["show", KEY, "--times"]);
    expect(times.code, times.err).toBe(0);
    expect(times.out).toContain(`task ${taskId} (ticket ${KEY}):`);
    const asJson = parseJson(
      z.looseObject({ taskId: z.string(), ticket: z.string().optional() }),
      (await s.run(["show", KEY, "--times", "--json"])).out,
    );
    expect(asJson).toMatchObject({ taskId, ticket: KEY });
    // A task without a key keeps the plain header.
    const plain = await start(s, "no slice of its own");
    expect((await s.run(["show", plain, "--times"])).out).toContain(
      `task ${plain}:`,
    );
  });

  it("narrows ofs improve --report to one task named by its key", async () => {
    const s = await scratch("improve");
    // Two tasks with a signal each (a person cancelled them), so the report counts one and
    // leaves the other out: an answer that ignored `--task` would count both.
    const keyed = await start(s, "the slice", KEY);
    const other = await start(s, "another slice", "0.2.5-3");
    for (const task of [keyed, other])
      expect((await s.run(["cancel", task, "--reason", "by hand"])).code).toBe(
        0,
      );

    const base = ["improve", "--report", "--factory", s.factory, "--json"];
    const all = parseJson(Report, (await s.run(base)).out);
    expect(all.signals).toBe(2);
    expect(all.task).toBeUndefined();

    const byKey = parseJson(
      Report,
      (await s.run([...base, "--task", KEY])).out,
    );
    // The report says which task it is of — the id the key resolved to — and counts its signal
    // alone, with the other task's left out.
    expect(byKey.task).toBe(keyed);
    expect(byKey.signals).toBe(1);
    expect(byKey.excluded.otherTasks).toBe(1);
    // The task id gives the same report as its key.
    expect(
      parseJson(Report, (await s.run([...base, "--task", keyed])).out),
    ).toEqual(byKey);
    // Another task's key gives a different one, of that task.
    const byOther = parseJson(
      Report,
      (await s.run([...base, "--task", "0.2.5-3"])).out,
    );
    expect(byOther.task).toBe(other);

    // A key no task of the factory carries is a usage error that says both halves of the rule.
    const unknown = await s.run([...base, "--task", "0.9.9-9"]);
    expect(unknown.code).not.toBe(0);
    expect(`${unknown.err}${unknown.out}`).toContain("ticket key");

    // A proposal (no --report) resolves the key too, in the factory it chooses: it counts the
    // signals of that task alone, which it could not do with the key unresolved or ignored.
    const pattern = present(
      byKey.patterns.find((p) => p.candidate)?.id,
      "a candidate of the keyed task",
    );
    const proposal = await s.run([
      "improve",
      "--factory",
      s.factory,
      "--task",
      KEY,
      "--pattern",
      pattern,
    ]);
    const said = `${proposal.out}${proposal.err}`;
    expect(said).toContain(`${pattern}  1 signals, 1 tasks`);
    expect(said).not.toContain("is not a candidate");
  });

  it("refuses a key of a factory that has never run, instead of failing on its missing store", async () => {
    const s = await scratch("unrun");
    const fresh = "never-run-factory";
    await registerFactory(
      writeFactory(temp("never-run"), { name: fresh, repositories: [] }),
      { env: personEnv({ OFS_HOME: s.home }) },
    );
    const base = ["improve", "--report", "--factory", fresh];
    // A task id needs no store: the report of a factory never run is the empty one it always was.
    const byId = await s.run([...base, "--task", "t-zzzzzz", "--json"]);
    expect(byId.code, byId.err).toBe(0);
    expect(parseJson(Report, byId.out).signals).toBe(0);
    // A key needs one, and a factory without a store carries no key: a usage error (exit 2).
    const byKey = await s.run([...base, "--task", KEY]);
    expect(byKey.code).toBe(2);
    expect(byKey.err).toContain(`names no task of ${fresh}`);
    // `ofs verify` with the same factory named says the same thing, not a missing store.
    const verified = await s.run(["verify", KEY, "--factory", fresh]);
    expect(verified.code).toBe(2);
    expect(verified.err).toContain(`names no task of ${fresh}`);
  });

  it("says what is wrong with a store it cannot read, rather than that no task carries the key", async () => {
    const s = await scratch("broken");
    await start(s, "the slice", KEY);
    // A state store of a schema this version does not know: the factory **has** state, so a
    // lookup there must report the store, not answer that the key names no task.
    tamper(stateDbOf(s), [`UPDATE schema_version SET version = ${2 ** 30}`]);
    const byKey = await s.run(["verify", KEY, "--factory", s.factory]);
    expect(byKey.code).not.toBe(0);
    expect(byKey.err).toContain("schema version");
    expect(byKey.err).not.toContain("names no task of");
  });

  it("takes a key with dots at ofs run and refuses one with a separator", async () => {
    const s = await scratch("dots");
    const taskId = await start(s, "a slice of 0.2.5", KEY);
    expect(
      parseJson(ShownTask, (await s.run(["show", taskId, "--json"])).out)
        .ticket,
    ).toBe(KEY);
    const refused = await s.run([
      "run",
      "a key with a separator",
      "--factory",
      s.factory,
      "--ticket",
      "0.2.5/2",
    ]);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("is not a ticket key");
  });
});
