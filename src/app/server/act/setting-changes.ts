/**
 * The record of what the control room changed of the machine's settings, and of the automations'
 * files it wrote: `$OFS_HOME/setting-changes.jsonl`. Such a change belongs to no task, so no task's
 * log has it. A line `asked` is written before the change and `done` or `refused` after it, so a server
 * that is stopped in between leaves an `asked` alone: the setting is then as before or as asked,
 * and the page shows which.
 */
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ofsHome } from "../../../exec/home.js";

const FILE = "setting-changes.jsonl";

/** One change: which setting, of what, and how it was and shall be. */
export interface SettingChange {
  readonly setting:
    | "parallel-tasks"
    | "factory-source"
    | "plugin"
    | "automation"
    | "complaints";
  readonly factory?: string;
  readonly plugin?: string;
  readonly automation?: string;
  readonly from: string | number;
  readonly to: string | number;
}

/** Makes the change `by` asked for, between its two lines of the record. */
export async function recorded(
  env: NodeJS.ProcessEnv,
  by: string,
  change: SettingChange,
  make: () => Promise<void> | void,
): Promise<void> {
  const id = randomUUID();
  const actor = { kind: "person", name: by, via: "control-room" };
  const write = (state: "asked" | "done" | "refused") => {
    const line = { id, at: new Date().toISOString(), state, actor, ...change };
    appendFileSync(join(ofsHome(env), FILE), `${JSON.stringify(line)}\n`, {
      mode: 0o600,
    });
  };
  mkdirSync(ofsHome(env), { recursive: true });
  // A change that cannot be recorded is not made.
  write("asked");
  try {
    await make();
  } catch (error) {
    write("refused");
    throw error;
  }
  write("done");
}
