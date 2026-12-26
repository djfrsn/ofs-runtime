// @module-tag protection
/**
 * `BESIDE_FORMAT` says what two runners of one home agree on when one takes over from the other. This
 * holds the number to what it stands for: the tables of `runtime.db`, the table of the leases, and
 * how long a heartbeat and a lease hold.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { LEASE } from "../../src/exec/cancel-watch.js";
import { factoryPaths } from "../../src/exec/home.js";
import { Store } from "../../src/exec/store.js";
import { MachineState } from "../../src/runtime/machine.js";
import { HEARTBEAT } from "../../src/runtime/presence.js";
import { BESIDE_FORMAT } from "../../src/runtime/runtime-tables.js";
import { WorkPool } from "../../src/runtime/work-pool.js";
import { useTemp } from "./helpers.js";

const temp = useTemp();

/** What each number stood for. One that was released is never edited: a change adds the next. */
const AGREED = new Map([
  [1, "dcd99ba3db546b51"],
  // Who may take a slot of a factory with a number of its own.
  [2, "dcd99ba3db546b51"],
]);

/** Every table and index of the database, without what is only layout. */
function tablesOf(file: string, like = "%"): string[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND tbl_name LIKE ? ORDER BY name",
      )
      .all(like)
      .map(({ sql }) => String(sql).replace(/\s+/g, " "));
  } finally {
    db.close();
  }
}

it("a change of what two runners share raises BESIDE_FORMAT", () => {
  const home = temp("home");
  const env = { OFS_HOME: home };
  MachineState.open(env).close();
  WorkPool.open(env).close();
  const factory = { name: "leases", root: temp("factory") };
  Store.open(factory, { env }).close();
  const file = factoryPaths(factory, env).stateDb;
  const shared = {
    tables: tablesOf(join(home, "runtime.db")),
    leases: tablesOf(file, "leases"),
    lease: LEASE,
    heartbeat: HEARTBEAT,
  };
  expect(shared.tables.length).toBeGreaterThan(10);
  expect(shared.leases).toHaveLength(1);
  const digest = createHash("sha256")
    .update(JSON.stringify(shared))
    .digest("hex")
    .slice(0, 16);
  expect(
    AGREED.get(BESIDE_FORMAT),
    `what two runners share changed: raise BESIDE_FORMAT (src/runtime/runtime-tables.ts) and add the new number here with ${digest}`,
  ).toBe(digest);
});
