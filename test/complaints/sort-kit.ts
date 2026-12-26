/** A factory whose complaints a fake small model sorts, in a scratch home, with a clock moved by hand. */
import { expect } from "vitest";
import { z } from "zod";
import { newEvent } from "../../src/exec/events.js";
import type { Complaint } from "../../src/exec/events/complaint.js";
import {
  FakeAgent,
  scriptTable,
  type FakeReply,
} from "../../src/exec/fake-agent.js";
import type { Json, TurnRequest } from "../../src/model/types.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import {
  cli,
  closeBeforeRemoval,
  parseJson,
  personEnv,
  present,
  sampleRules,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";

const temp = useTemp("file");
export const HOUR = 60 * 60 * 1000;
const NAME = "sorted-factory";

/** One problem in three wordings, as this repository's own factory met it. */
const refused = (what: string): Complaint => ({
  what,
  how: "Run it again.",
  cost: "2 turns",
});
export const GREP = refused(
  "The policy denied a grep because its pattern held the word dismiss",
);
export const LOG = refused(
  "Reading a log was not allowed: the command had `retry` in a string",
);
export const ECHO = refused(
  "A harmless echo is refused when the text names a home folder",
);
export const REFUSED = [GREP, LOG, ECHO];
export const FLAKY: Complaint = {
  what: "test/cart.test.ts fails one time in 5",
  how: "Run it 5 times.",
  cost: "3 runs",
  kind: "slow-or-flaky-test",
};
export const TITLE = "Harmless commands are refused for a word in them";

const Listed = z.object({
  away: z.number(),
  sorting: z.looseObject({
    waiting: z.number(),
    cost: z.looseObject({ turns: z.number() }),
    last: z.looseObject({ state: z.string() }).optional(),
  }),
  groups: z.array(
    z.looseObject({
      id: z.string(),
      title: z.string(),
      kind: z.object({ id: z.string(), label: z.string() }),
      weight: z.string().optional(),
      reason: z.string().optional(),
      tasks: z.number(),
      reports: z.number(),
      complaints: z.array(
        z.looseObject({ eventId: z.string(), what: z.string() }),
      ),
    }),
  ),
});

type Problem = Record<string, Json>;
type SortReply = (turn: TurnRequest) => FakeReply | Promise<FakeReply>;
export const problems = (...list: Problem[]): FakeReply => ({
  result: { problems: list },
  usage: { inputTokens: 900, outputTokens: 90, costUsd: 0.002 },
});

/** The numbers the prompt gives to the complaints that hold `text`. */
export const numbersOf = (turn: TurnRequest, text: string): number[] =>
  [...turn.prompt.matchAll(/^\{"number":(\d+).*$/gm)]
    .filter(([line]) => line.includes(text))
    .map(([, n]) => Number(n));
export const everyNumber = (turn: TurnRequest) => numbersOf(turn, "");

/** A home whose small model answers with `answer`; `complain` leaves complaints as a stage would. */
export async function setup(answer: SortReply) {
  const home = temp("sort-home");
  const env = personEnv({ OFS_HOME: home });
  delete env["OFS_CLAUDE_CODE_MODEL"];
  const dir = writeFactory(temp("sort"), { name: NAME, repositories: [] });
  const { factory: entry } = await registerFactory(dir, { env });
  let now = Date.parse("2026-03-04T10:00:00Z");
  let reply = answer;
  const asked: TurnRequest[] = [];
  const work = scriptTable(sampleRules());
  const runtime = openRuntime({
    env,
    cwd: dir,
    pollMs: 5,
    titles: true,
    now: () => now,
    driverFactory: ({ sessions }) =>
      new FakeAgent(
        (turn) => {
          if (turn.kind !== "sort") return work(turn);
          asked.push(turn);
          return reply(turn);
        },
        { sessions },
      ),
  });
  closeBeforeRemoval(() => runtime.close());
  const { store, executor } = await runtime.prepare(entry);
  const lines: string[] = [];
  const ofs = (args: string[]) =>
    cli(args, { home, cwd: dir, runtime: { now: () => now } });
  const list = async () => {
    const r = await ofs(["complaints", "--json"]);
    expect(r.code, r.err).toBe(0);
    return parseJson(Listed, r.out);
  };
  return {
    runtime,
    store,
    asked,
    lines,
    ofs,
    list,
    answer: (next: SortReply) => void (reply = next),
    pass: (ms: number) => void (now += ms),
    /** One task that made these complaints; its id. */
    complain: (...given: Complaint[]): string => {
      now += 1000;
      const { id } = executor.createTask("Change it", {
        name: "Change it",
        nameFrom: "given",
      });
      store.append(
        id,
        given.map((one) =>
          newEvent("complaint.reported", { visit: 1, ...one }),
        ),
        { runId: `${id}/root` },
      );
      return id;
    },
    /** What `ofs start --drain` does. */
    drain: () =>
      runStartLoop(runtime, { drain: true, log: (line) => lines.push(line) }),
    titled: async (title: string) =>
      present(
        (await list()).groups.find((group) => group.title === title),
        title,
      ),
    events: () => store.allEvents().map(({ type }) => type),
  };
}

export const refusedAsOne: SortReply = (turn) =>
  problems({
    title: TITLE,
    slows: "high",
    reason: "Each costs several turns",
    complaints: everyNumber(turn),
  });
