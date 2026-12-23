/**
 * What the runtime process of a home was asked to stop by, read from `runtime.db` opened
 * read-only (no folder, no table, no pragma, no write), as `readMachineStatus` reads who holds the
 * lock. For a reader that only shows it: the control room says that a runner is stopping.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { ofsHome } from "../exec/home.js";
import type { StopHow } from "./machine.js";

const rowSchema = z
  .object({ how: z.enum(["after-steps", "now"]).nullable() })
  .optional();

/**
 * The request written for the process that holds the `ofs start` lock now; `undefined` when
 * nothing was asked of it, when no process holds the lock, and when the file or a table is missing.
 */
export function readStopAsked(
  env: NodeJS.ProcessEnv = process.env,
): StopHow | undefined {
  const file = join(ofsHome(env), "runtime.db");
  if (!existsSync(file)) return undefined;
  const db = new DatabaseSync(file, { readOnly: true, timeout: 2000 });
  try {
    const tables = db
      .prepare(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('processes', 'stop_requests')",
      )
      .get();
    if (Number(tables?.["n"]) !== 2) return undefined;
    const row = rowSchema.parse(
      db
        .prepare(
          "SELECT how FROM stop_requests WHERE owner = (SELECT owner FROM processes WHERE name = 'start')",
        )
        .get(),
    );
    return row?.how ?? undefined;
  } finally {
    db.close();
  }
}
