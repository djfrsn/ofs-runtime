/**
 * What the two test files of the note on a gate (`ofs gate note`, `D-note-1`) share: a scratch
 * home with one task waiting at its `ship` gate, a clock the test moves by whole minutes, and the
 * commands that write a note.
 *
 * Every clock is injected, so staleness is decided by the test and by nothing that passes while it
 * runs. Nothing here calls a model.
 */
import { join } from "node:path";
import { expect } from "vitest";
import { z } from "zod";
import { updateConfig } from "../../src/registry/config.js";
import type { DelegateMapping } from "../../src/registry/delegates.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  taskIdFrom,
  writeFactory,
  type CliRun,
} from "./helpers.js";

/** An agent's shell: a coding agent's marker set, and no terminal. */
export const AGENT_SHELL = { env: { CLAUDECODE: "1" }, interactive: false };

/** The clock every command of a test starts from; the test moves it by whole minutes. */
export const BASE = Date.parse("2026-07-01T09:00:00.000Z");
export const MINUTE = 60_000;

/** How a test runs `ofs` on its own home, with the clock it chooses. */
type Run = (
  args: string[],
  options?: { env?: NodeJS.ProcessEnv; interactive?: boolean; now?: number },
) => Promise<CliRun>;

export interface Gated {
  home: string;
  factory: string;
  /** The factory's `state.db`, for the test that reads the gates table's columns. */
  db: string;
  taskId: string;
  gateId: string;
  run: Run;
  /** Declares `delegates` in this home's `config.yaml`, as a person would. */
  declare: (delegates: Record<string, DelegateMapping>) => void;
  /** Sets `gateNotes.staleMinutes` in this home's `config.yaml`. */
  staleAfter: (minutes: number) => void;
}

/** Throwaway directories of the test file that is running (`useTemp()`). */
export type Temp = (prefix: string) => string;

/** A scratch home with one task of a small factory waiting at its `ship` gate. */
export async function atShipGate(
  temp: Temp,
  prefix: string,
  spec: { shipGateXOfs?: string } = {},
): Promise<Gated> {
  const home = temp(`${prefix}-home`);
  const env = personEnv({ OFS_HOME: home });
  const name = `${prefix}-factory`;
  const registered = await registerFactory(
    writeFactory(temp(prefix), { name, repositories: [], ...spec }),
    { env },
  );
  const drivers = fakeDrivers();
  const run: Run = (args, options = {}) => {
    const call: Parameters<typeof cli>[1] = {
      home,
      driverFactory: drivers.factory,
    };
    if (options.env !== undefined) call.env = options.env;
    if (options.interactive !== undefined)
      call.interactive = options.interactive;
    const { now } = options;
    if (now !== undefined) call.runtime = { now: () => now };
    return cli(args, call);
  };
  const started = await run(["run", "make a change", "--factory", name]);
  expect(started.code, started.err).toBe(0);
  return {
    home,
    factory: name,
    db: join(home, "factories", registered.factory.id, "state.db"),
    taskId: taskIdFrom(started.out),
    gateId: gateIdFrom(started.out),
    run,
    declare: (delegates) =>
      updateConfig(personEnv({ OFS_HOME: home }), (config) => {
        config.delegates = delegates;
      }),
    staleAfter: (minutes) =>
      updateConfig(personEnv({ OFS_HOME: home }), (config) => {
        config.gateNotes.staleMinutes = minutes;
      }),
  };
}

const Payload = z.looseObject({ type: z.string(), payload: z.looseObject({}) });

/** One event's payload, as the schema above reads it from `ofs log --json`. */
export type LoggedPayload = z.output<typeof Payload>["payload"];

/** The payloads of one event type of the task's log, in order. */
export async function payloads(
  g: Gated,
  type: string,
): Promise<LoggedPayload[]> {
  const log = await g.run(["log", g.taskId, "--json"]);
  expect(log.code, log.err).toBe(0);
  return log.out
    .trim()
    .split("\n")
    .map((line) => Payload.parse(JSON.parse(line)))
    .filter((e) => e.type === type)
    .map((e) => e.payload);
}

/** A gate with its note, as a `--json` reader prints it. */
export const gateJson = z.looseObject({
  id: z.string(),
  note: z
    .looseObject({
      by: z.string(),
      delegate: z.string().optional(),
      text: z.string(),
      at: z.string(),
      ageSeconds: z.number(),
      stale: z.boolean(),
      /** The limit `stale` was decided against, for a reader that shows the note later. */
      staleAfterSeconds: z.number(),
    })
    .optional(),
});

/** `ofs gate note <gate> --text "..."`, from a person's terminal at `now`. */
export const note = (g: Gated, text: string, now = BASE) =>
  g.run(["gate", "note", g.gateId, "--text", text], { now });

/** `ofs gate note <gate> --text "..." --as <delegate>`, from an agent's shell at `now`. */
export const noteAs = (
  g: Gated,
  text: string,
  delegate = "foreman-bot",
  now = BASE,
) =>
  g.run(["gate", "note", g.gateId, "--text", text, "--as", delegate], {
    ...AGENT_SHELL,
    now,
  });

/** `ofs gate note <gate> --clear`, from a person's terminal at `now`. */
export const clearNote = (g: Gated, now = BASE) =>
  g.run(["gate", "note", g.gateId, "--clear"], { now });
