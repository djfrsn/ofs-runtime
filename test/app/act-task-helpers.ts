/**
 * Scratch homes for a person's commands given from the control room: one task of a small factory,
 * at its gate, paused, failed, cancelled there, or on older files than its factory has now.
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
  makeRepo,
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
  /** The person's checkout, for a task whose factory drives a repository. */
  checkout?: string;
}

/**
 * A scratch home with one task of a small factory: at its gate, paused or cancelled there or left on older files, or failed
 * at `implement`; `failed-in-repo` is a failed one whose factory drives a real git checkout.
 */
export async function scratchTask(
  prefix: string,
  how: "gate" | "paused" | "failed" | "failed-in-repo" | "older" | "cancelled",
  edit: (yaml: string) => string = (yaml) => yaml,
): Promise<Scratch> {
  const home = temp(`${prefix}-home`);
  const factory = `${prefix}-factory`;
  const inRepo = how === "failed-in-repo";
  const fails = how === "failed" || inRepo;
  const dir = writeFactory(temp(prefix), {
    name: factory,
    repositories: inRepo ? [{ owner: "acme-test", name: prefix }] : [],
  });
  const file = join(dir, "factory.yaml");
  writeFileSync(file, edit(readFileSync(file, "utf8")));
  const checkout = inRepo
    ? makeRepo(
        join(temp(`${prefix}-repo`), prefix),
        `git@github.com:acme-test/${prefix}.git`,
      )
    : undefined;
  await registerFactory(dir, {
    env: personEnv({ OFS_HOME: home }),
    ...(checkout !== undefined && {
      checkouts: { [`acme-test/${prefix}`]: checkout },
    }),
  });
  // `implement` writes nothing where the task is to fail, so its check fails every attempt.
  const drivers = fails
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
  expect(started.code, started.err).toBe(fails ? 1 : 0);
  if (how === "cancelled") {
    const cancelled = await run(["cancel", taskIdFrom(started.out)]);
    expect(cancelled.code, cancelled.err).toBe(0);
  }
  if (how === "paused") {
    const paused = await run(["pause", taskIdFrom(started.out)]);
    expect(paused.code, paused.err).toBe(0);
  }
  if (how === "older") {
    // The prompt of the next stage changes while the task waits; its gate is answered, not run.
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace("Report what was done.", "Report."),
    );
    const gate = gateIdFrom(started.out);
    const answered = await run(["answer", gate, "approve", "--no-run"]);
    expect(answered.code, answered.err).toBe(0);
  }
  return {
    home,
    factory,
    dir,
    taskId: taskIdFrom(started.out),
    ...(checkout !== undefined && { checkout }),
  };
}
