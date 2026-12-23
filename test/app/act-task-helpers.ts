/**
 * Scratch homes for a person's commands given from the control room: one task of a small factory,
 * at its gate, failed, or held because its factory's files changed.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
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
} from "../runtime/helpers.js";
import { PERSON } from "./act-helpers.js";

const temp = useTemp();

export interface Scratch {
  home: string;
  factory: string;
  /** The folder of the factory's files. */
  dir: string;
  taskId: string;
}

/** A scratch home with one task of a small factory: at its gate, or failed at `implement`. */
export async function scratchTask(
  prefix: string,
  how: "gate" | "failed" | "held",
  edit: (yaml: string) => string = (yaml) => yaml,
): Promise<Scratch> {
  const home = temp(`${prefix}-home`);
  const factory = `${prefix}-factory`;
  const dir = writeFactory(temp(prefix), { name: factory, repositories: [] });
  const file = join(dir, "factory.yaml");
  writeFileSync(file, edit(readFileSync(file, "utf8")));
  await registerFactory(dir, { env: personEnv({ OFS_HOME: home }) });
  // `implement` writes nothing where the task is to fail, so its check fails every attempt.
  const drivers =
    how === "failed"
      ? fakeDrivers(
          sampleRules([
            {
              kind: "stage",
              stage: "implement",
              reply: reply.done({ summary: "nothing" }),
            },
          ]),
        )
      : fakeDrivers();
  const run = (args: string[]) =>
    cli(args, { home, env: PERSON, driverFactory: drivers.factory });
  const started = await run(["run", "make a change", "--factory", factory]);
  expect(started.code, started.err).toBe(how === "failed" ? 1 : 0);
  if (how === "held") {
    // The prompt of the next stage changes while the task waits: its answer holds it.
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace("Report what was done.", "Report."),
    );
    const answered = await run(["answer", gateIdFrom(started.out), "approve"]);
    expect(answered.code).toBe(1);
  }
  return { home, factory, dir, taskId: taskIdFrom(started.out) };
}
