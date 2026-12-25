/**
 * Shared by the tests of what is recorded of a task's change after its merge (`ofs qa`): a scratch
 * home whose factory lands changes, as far as the outputs of its last stage say.
 */
import { expect } from "vitest";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import { newEvent, type NewEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject } from "../../src/model/types.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  cli,
  type CliRun,
  type FactoryFiles,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  personEnv,
  sampleRules,
  taskIdFrom,
  writeFactory,
} from "./helpers.js";

export const LANDED = "c0ffee".padEnd(40, "1");
export const BEFORE = "b".repeat(40);

const Event = z.looseObject({ type: z.string(), payload: z.looseObject({}) });
type LoggedEvent = z.infer<typeof Event>;

export interface QaHome {
  home: string;
  factory: string;
  run(args: string[], env?: NodeJS.ProcessEnv): Promise<CliRun>;
  /** Runs a task to its end; `commit` is what its last stage says it landed. */
  finished(commit?: string, args?: string[]): Promise<string>;
  /** Writes an event only the runtime writes into the task's log. */
  append(taskId: string, event: NewEvent): void;
  /** Writes that the task delivered this pull request, as the delivery does. */
  delivered(taskId: string, number: number): void;
  events(taskId: string): Promise<LoggedEvent[]>;
  /** The payloads of the checks in the task's log, every one that was written. */
  checks(taskId: string): Promise<LoggedEvent["payload"][]>;
  /** The ids of the tasks there are. */
  tasks(): Promise<string[]>;
}

const Listed = z.array(z.looseObject({ id: z.string() }));

export async function qaHome(
  temp: (prefix: string) => string,
  prefix: string,
  spec: Partial<FactoryFiles> = {},
): Promise<QaHome> {
  const home = temp(`${prefix}-home`);
  const factory = `${prefix}-factory`;
  const root = writeFactory(temp(prefix), {
    name: factory,
    repositories: [],
    ...spec,
  });
  const environment = personEnv({ OFS_HOME: home });
  await registerFactory(root, { env: environment });
  const runWith = (
    args: string[],
    commit: string | undefined,
    env: NodeJS.ProcessEnv = {},
  ) => {
    const outputs: JsonObject =
      commit === undefined
        ? { report: "shipped" }
        : { report: "shipped", result: "merged", commit };
    return cli(args, {
      home,
      cwd: home,
      env: { OFS_ACTOR: "sam", ...env },
      driverFactory: fakeDrivers(
        sampleRules([
          { kind: "stage", stage: "report", reply: reply.done(outputs) },
        ]),
      ).factory,
    });
  };
  const run: QaHome["run"] = (args, env) => runWith(args, undefined, env);
  const events: QaHome["events"] = async (taskId) =>
    (await run(["log", taskId, "--json"])).out
      .trim()
      .split("\n")
      .map((line) => parseJson(Event, line));
  const append: QaHome["append"] = (taskId, event) => {
    const store = Store.open({ name: factory, root }, { env: environment });
    try {
      store.append(taskId, [event], { runId: rootRunId(taskId) });
    } finally {
      store.close();
    }
  };
  return {
    home,
    factory,
    run,
    events,
    async finished(commit, args = []) {
      const started = await run([
        "run",
        "make a change",
        "--factory",
        factory,
        ...args,
      ]);
      expect(started.code, started.err).toBe(0);
      const answered = await runWith(
        ["answer", gateIdFrom(started.out), "approve"],
        commit,
      );
      expect(answered.code, answered.out + answered.err).toBe(0);
      return taskIdFrom(started.out);
    },
    append,
    delivered: (taskId, number) =>
      append(
        taskId,
        newEvent("deliver.pull_request", {
          visit: 1,
          attempt: 1,
          action: "opened",
          url: `https://github.com/acme-test/web/pull/${number}`,
          number,
          base: "main",
          head: `ofs/${taskId}`,
          commit: "a".repeat(40),
          draft: false,
        }),
      ),
    checks: async (taskId) =>
      (await events(taskId))
        .filter(({ type }) => type === "qa.recorded")
        .map(({ payload }) => payload),
    tasks: async () =>
      parseJson(Listed, (await run(["tasks", "--json"])).out).map(
        ({ id }) => id,
      ),
  };
}
