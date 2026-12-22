/**
 * An estimated cost end to end: a task whose turns carry a reported cost, an estimate with the
 * cached split, and no usage at all. `ofs show`, `ofs show --json` and `ofs log` must say which of
 * the three each figure is, the sums must keep them apart, and `ofs verify` must stay clean — a
 * log whose turns hold the new fields is still a log the runtime wrote.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

/** 1000 fresh + 800 cached-read + 100 cache-write input tokens and 20 output, at luna's prices. */
const ESTIMATE = {
  inputTokens: 1900,
  outputTokens: 20,
  cachedReadTokens: 800,
  cachedWriteTokens: 100,
  estimatedCostUsd: 0.00026,
  estimatePrices: {
    model: "gpt-5.6-luna",
    source: "default",
    input: 0.2,
    cachedInput: 0.02,
    cacheWrite: 0.2,
    output: 1.2,
  },
} as const;

/** A turn written before the cached split existed: tokens and a reported cost, nothing else. */
const OLD_USAGE = {
  inputTokens: 10,
  outputTokens: 5,
  costUsd: 0.0125,
} as const;

const rules: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    attempt: 1,
    // A turn with no usage at all: neither tokens nor a cost, so nothing to estimate from.
    reply: reply.raw("I forgot the result block."),
  },
  {
    kind: "stage",
    stage: "implement",
    reply: reply.done(
      { summary: "wrote change.txt" },
      { files: { "change.txt": "ready\n" }, usage: { ...ESTIMATE } },
    ),
  },
  {
    kind: "stage",
    stage: "report",
    reply: reply.done({ report: "shipped" }, { usage: { ...OLD_USAGE } }),
  },
];

/** One `turn.completed` line of `ofs log --json`: only its usage is read here. */
const LoggedTurn = z.object({
  payload: z.object({ usage: z.unknown().optional() }),
});

const ShownCost = z.object({
  cost: z.object({
    turns: z.number(),
    reportedUsd: z.number().optional(),
    estimatedUsd: z.number().optional(),
    reported: z.number(),
    estimated: z.number(),
    notReported: z.number(),
  }),
});

describe("a task whose turns reported a cost, an estimate and nothing", () => {
  it("says which each figure is, keeps the sums apart and verifies clean", async () => {
    const home = temp("cost-home");
    const env = personEnv({ OFS_HOME: home });
    const name = "cost-factory";
    await registerFactory(
      writeFactory(temp("cost"), { name, repositories: [] }),
      { env },
    );
    const drivers = fakeDrivers(sampleRules(rules));
    const run = (args: string[]) =>
      cli(args, { home, cwd: home, driverFactory: drivers.factory });

    const started = await run(["run", "make a change", "--factory", name]);
    expect(started.code, started.err).toBe(0);
    const taskId = taskIdFrom(started.out);
    const answered = await run(["answer", gateIdFrom(started.out), "approve"]);
    expect(answered.code, answered.err).toBe(0);

    // `ofs show`: one line that names all three, and never a zero for what nobody stated.
    const shown = await run(["show", taskId]);
    expect(shown.code, shown.err).toBe(0);
    const line = shown.out
      .split("\n")
      .find((l) => l.startsWith("  cost: "))
      ?.trim();
    expect(line).toContain("$0.0125 reported");
    expect(line).toContain("~$0.0003 estimated over 1 turn");
    expect(line).toMatch(/\d+ turns? reported no cost/);

    const json = await run(["show", taskId, "--json"]);
    const { cost } = ShownCost.parse(JSON.parse(json.out));
    expect(cost.reportedUsd).toBe(0.0125);
    // The estimate is its own sum: it is never added into the reported one.
    expect(cost.estimatedUsd).toBe(0.00026);
    expect(cost.reported).toBe(1);
    expect(cost.estimated).toBe(1);
    // Edge and gate turns carry no usage, so they are the turns that reported nothing.
    expect(cost.notReported).toBeGreaterThan(0);
    expect(cost.turns).toBe(cost.reported + cost.estimated + cost.notReported);

    // `ofs log`: per turn, in the same three words.
    const log = await run(["log", taskId]);
    expect(log.code, log.err).toBe(0);
    expect(log.out).toContain("· ~$0.0003 estimated");
    expect(log.out).toContain("· $0.0125");
    expect(log.out).toContain("· cost not reported");

    // The log as stored keeps the cached split and the prices the estimate used.
    const jsonLog = await run(["log", taskId, "--json"]);
    const logged = jsonLog.out
      .split("\n")
      .filter((l) => l.includes('"turn.completed"'))
      .map((l) => LoggedTurn.parse(JSON.parse(l)).payload.usage);
    expect(logged).toContainEqual({ ...ESTIMATE });
    expect(logged).toContainEqual({ ...OLD_USAGE });

    const verified = await run(["verify", taskId]);
    expect(verified.code, verified.out + verified.err).toBe(0);
    expect(verified.out).toContain("consistent");
  });
});
