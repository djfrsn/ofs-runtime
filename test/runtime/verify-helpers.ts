/**
 * Helpers for the `ofs verify` tests: a scratch home with one task waiting at a gate, statements
 * run straight against its state store (what a tamperer can do), a digest of every file of the
 * home, and the shape of the command's `--json` output.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect } from "vitest";
import { z } from "zod";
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

/** The temporary-directory maker of `useTemp()`, which each test file owns. */
export type Temp = (prefix: string) => string;

export interface Scratch {
  home: string;
  /** The factory's `state.db`. */
  db: string;
  factoryId: string;
  factory: string;
  taskId: string;
  gateId: string;
  /** Runs `ofs` on this home, with the fake agent and the home as the current directory. */
  run: (args: string[]) => Promise<CliRun>;
}

/** A scratch home with one factory and one task waiting at its `ship` gate. */
export async function atGate(temp: Temp, prefix: string): Promise<Scratch> {
  const home = temp(`${prefix}-home`);
  const env = personEnv({ OFS_HOME: home });
  const name = `${prefix}-factory`;
  const registered = await registerFactory(
    writeFactory(temp(prefix), { name, repositories: [] }),
    { env },
  );
  const drivers = fakeDrivers();
  const run = (args: string[]) =>
    cli(args, { home, cwd: home, driverFactory: drivers.factory });
  const started = await run(["run", "make a change", "--factory", name]);
  expect(started.code, started.err).toBe(0);
  return {
    home,
    db: join(home, "factories", registered.factory.id, "state.db"),
    factoryId: registered.factory.id,
    factory: name,
    taskId: taskIdFrom(started.out),
    gateId: gateIdFrom(started.out),
    run,
  };
}

/** Statements run straight against the state store, as a tamperer would. */
export function tamper(db: string, statements: readonly string[]): void {
  const handle = new DatabaseSync(db);
  try {
    for (const statement of statements) handle.exec(statement);
  } finally {
    handle.close();
  }
}

/** Turns the store back into one of before a task's row held its ticket, name, trigger and source. */
export const olderStore = (db: string): void =>
  tamper(db, [
    "DROP INDEX tasks_by_ticket",
    "DROP INDEX tasks_by_status",
    "DROP INDEX tasks_by_automation",
    ...["ticket", "name", "stand_in", "started_by", "factory_source"].map(
      (column) => `ALTER TABLE tasks DROP COLUMN ${column}`,
    ),
    "DROP TABLE ends_to_check",
    "UPDATE schema_version SET version = version - 1",
  ]);

/** The first column of the first row of `sql`, read straight from the state store. */
export function readValue(db: string, sql: string): string {
  const handle = new DatabaseSync(db, { readOnly: true });
  try {
    return String(Object.values(handle.prepare(sql).get() ?? {})[0]);
  } finally {
    handle.close();
  }
}

/** Every file under `dir` with its SHA-256. */
export function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const path = join(d, name);
      if (statSync(path).isDirectory()) walk(path);
      else
        out.set(
          relative(dir, path),
          createHash("sha256").update(readFileSync(path)).digest("hex"),
        );
    }
  };
  walk(dir);
  return out;
}

export const Verification = z.object({
  factory: z.object({ id: z.string(), name: z.string() }),
  taskId: z.string(),
  /** The task's ticket key, when it carries one (`ofs run --ticket`). */
  ticket: z.string().optional(),
  events: z.number(),
  consistent: z.boolean(),
  differences: z.array(
    z.object({
      kind: z.string(),
      field: z.string(),
      gateId: z.string().optional(),
      table: z.string(),
      log: z.string(),
      event: z
        .object({ seq: z.number(), type: z.string(), id: z.string() })
        .optional(),
      digests: z
        .object({
          table: z.object({ bytes: z.number(), sha256: z.string() }).optional(),
          log: z.object({ bytes: z.number(), sha256: z.string() }).optional(),
        })
        .optional(),
      message: z.string(),
    }),
  ),
});

export const AllVerifications = z.object({
  verified: z.number(),
  differing: z.number(),
  tasks: z.array(Verification),
});

/** The position of a task as stored, so that a test can put another one in its row. */
export const StoredPosition = z.object({ stack: z.array(z.unknown()) });
