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
  /** It was started with `--read-only`. */
  readOnly: z.boolean().optional(),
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
  const draft = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(draft, `${JSON.stringify(state)}\n`);
    renameSync(draft, file);
  } catch (error) {
    rmSync(draft, { force: true });
    throw error;
  }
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

/**
 * Waits until no living runner says it serves a control room, at most `ms`: `ofs restart` starts
 * its server only once the old runner's, which is stopped after the runner, has let go of the port.
 */
export async function controlRoomGone(
  env: NodeJS.ProcessEnv,
  ms = 10_000,
): Promise<void> {
  const until = Date.now() + ms;
  while (readControlRoomState(env) !== undefined && Date.now() < until)
    await new Promise((r) => setTimeout(r, 20));
}
