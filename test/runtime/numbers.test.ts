/**
 * `ofs numbers`, and the places `ofs show --json` gives: over a task the executor ran to its gate
 * with the fake agent, and over the same log as a version before places wrote it.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { registerFactory } from "../../src/registry/registry.js";
import { cli, parseJson, personEnv, useTemp, writeFactory } from "./helpers.js";
import { atGate, tamper, type Scratch } from "./verify-helpers.js";

const temp = useTemp();

const Numbers = z.looseObject({
  timeMs: z.number(),
  agentTime: z.looseObject({ ms: z.number(), turns: z.number() }),
  commandTime: z.object({ ms: z.number(), commands: z.number() }),
  cost: z.looseObject({ usd: z.number().nullable() }),
});
const Report = z.looseObject({
  since: z.string().nullable(),
  total: Numbers,
  byPlace: z.array(Numbers.extend({ place: z.string() })),
});

const Shown = z.looseObject({
  reportedEffort: z.array(z.looseObject({ place: z.string() })),
  checkRuns: z.array(z.looseObject({ name: z.string(), place: z.string() })),
});

async function read<S extends z.ZodType>(
  { run }: Scratch,
  schema: S,
  ...args: string[]
) {
  const answer = await run([...args, "--json"]);
  expect(answer.code, answer.err).toBe(0);
  return parseJson(schema, answer.out);
}

/** The log as it was before places were recorded. */
const forgetPlaces = ({ db }: Scratch) =>
  tamper(db, [
    "DROP TRIGGER events_no_update",
    "UPDATE events SET body = json_remove(body, '$.payload.place')",
    `CREATE TRIGGER events_no_update BEFORE UPDATE ON events
       BEGIN SELECT RAISE(ABORT, 'the event log is append-only'); END`,
  ]);

describe("the place of a task's work", () => {
  it("is given by ofs numbers and ofs show, the same for a log without it", async () => {
    const scratch = await atGate(temp, "places");
    const numbers = () =>
      read(scratch, Report, "numbers", "--factory", scratch.factory);
    const show = () => read(scratch, Shown, "show", scratch.taskId);

    const report = await numbers();
    expect(report.byPlace).toEqual([{ place: "local", ...report.total }]);
    expect(report.total).toMatchObject({
      agentTime: { turns: 1 },
      commandTime: { commands: 1 },
    });
    expect(report.total.timeMs).toBe(
      report.total.agentTime.ms + report.total.commandTime.ms,
    );
    const shown = await show();
    expect(shown.reportedEffort.map(({ place }) => place)).toEqual(["local"]);
    expect(shown.checkRuns).toMatchObject([
      { name: "change-file", passed: true, place: "local" },
    ]);

    forgetPlaces(scratch);
    expect(await numbers()).toEqual(report);
    const old = await show();
    expect(old.reportedEffort).toEqual(shown.reportedEffort);
    expect(old.checkRuns).toEqual(shown.checkRuns);
    const verified = await scratch.run(["verify", scratch.taskId]);
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("is printed as text, with the total first", async () => {
    const { run, factory } = await atGate(temp, "place-text");
    const { out, code } = await run(["numbers", "--factory", factory]);
    expect(code).toBe(0);
    expect(out).toMatch(
      /^numbers of place-text-factory\nevery place: \d+\.\d\dh\n {2}agent hours: .* \(turns: 1\)\n {2}commands: .* \(commands: 1\)\n {2}cost: .*\nplace local: /,
    );
  });

  it("has no row for a factory that never ran", async () => {
    const home = temp("home");
    const dir = writeFactory(temp("idle"), { name: "idle", repositories: [] });
    await registerFactory(dir, { env: personEnv({ OFS_HOME: home }) });
    const args = ["numbers", "--factory", "idle", "--since", "7d", "--json"];
    const { out, code } = await cli(args, { home });
    expect(code).toBe(0);
    expect(JSON.parse(out)).toMatchObject({
      since: expect.any(String),
      byPlace: [],
      total: { timeMs: 0 },
    });
  });
});
