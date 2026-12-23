/**
 * What the runner says about the control room it supervises (`ofs start --serve`): one small file
 * in `$OFS_HOME`, written whole and renamed into place, read by `ofs doctor`. It is working data:
 * the runner removes it when it stops, and one left by a runner that died is read as none.
 */
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ofsHome } from "../exec/home.js";
import { pidAlive } from "./machine.js";

const stateSchema = z.object({
  /** The runner that supervises the server. */
  runnerPid: z.number(),
  /** The server's own process, while one runs. */
  pid: z.number().optional(),
  url: z.string(),
  state: z.enum(["serving", "restarting"]),
  /** How often the runner started the server again. */
  restarts: z.number(),
  /** Why the server last stopped, in its own words or by its exit. */
  lastReason: z.string().optional(),
  lastStoppedAt: z.string().optional(),
});

export type ControlRoomState = z.output<typeof stateSchema>;

const fileOf = (env: NodeJS.ProcessEnv) =>
  join(ofsHome(env), "control-room.json");

export function writeControlRoomState(
  env: NodeJS.ProcessEnv,
  state: ControlRoomState,
): void {
  const file = fileOf(env);
  mkdirSync(ofsHome(env), { recursive: true });
  writeFileSync(`${file}.${process.pid}.tmp`, `${JSON.stringify(state)}\n`);
  renameSync(`${file}.${process.pid}.tmp`, file);
}

export function removeControlRoomState(env: NodeJS.ProcessEnv): void {
  rmSync(fileOf(env), { force: true });
}

/** The state a living runner wrote; `undefined` when there is none or its runner is gone. */
export function readControlRoomState(
  env: NodeJS.ProcessEnv,
): ControlRoomState | undefined {
  let text: string;
  try {
    text = readFileSync(fileOf(env), "utf8");
  } catch {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const state = stateSchema.safeParse(value).data;
  return state !== undefined && pidAlive(state.runnerPid) ? state : undefined;
}
