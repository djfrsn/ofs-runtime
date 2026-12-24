/**
 * The stages of a mend task as this repository's factory runs them, for the tests of what each
 * does with a revert (`mend-proof.test.ts`, `mend-check.test.ts`).
 */
import { git } from "./direct-repos.js";
import type { Reported } from "./mend-forge.js";
import { type Mending, REVERT } from "./mend-setup.js";

/** The settings of the stage `mend` in this repository's factory. */
export const MENDS = {
  ...REVERT,
  LAND_BY: "direct",
  MEND_PROVEN_REVERT: "land",
};
/** And of its stage `land`. */
export const LANDS = { LAND_BY: "direct", LAND_BASE: "main" };
export const RED: Reported[] = [{ how: "FAILURE" }];

/** The stages of the task that `m` set up. */
export function stagesOf(m: Mending) {
  /** Main's newest commit as the runtime's log has it when the task is delivered. */
  let synced = "";
  const sync = () => {
    synced = m.at.tip();
  };
  const at = () => ({ OFS_TASK_BASE: synced });
  return {
    treeAt: (commit: string) => git(m.at.work, "rev-parse", `${commit}^{tree}`),
    /** What the delivery's sync finds. */
    sync,
    at,
    /** Whether the delivery's check is spared, and whether the gate stays closed. */
    spared: (red: string) => m.run(red, at(), ["proven", "main"]),
    unasked: async (red: string) =>
      (await m.run(red, at(), ["unasked", "main"])).code === 0,
    /** The stage `mend`, and then what the delivery's sync finds. */
    mend: async (red: string, env: NodeJS.ProcessEnv = MENDS) => {
      const ran = await m.run(red, env);
      sync();
      return ran;
    },
    land: (red: string) => m.run(red, LANDS, ["land"]),
  };
}
