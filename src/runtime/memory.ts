/** Reads what was recorded of the memory of the runtime's processes (docs/telemetry.md). */
import {
  type MemoryReading,
  type MomentReading,
  recordedMemory,
  recordedMoment,
} from "../telemetry/memory-read.js";
import { readControlRoomState } from "./control-room-state.js";
import { pidAlive } from "./presence.js";
import type { Runtime } from "./runtime.js";

export interface RuntimeMemory extends MemoryReading {
  /** The process id of the runner that runs now, when it records no samples. */
  runnerWithoutSamples?: number;
  /** The control room the runner serves now, when it records none; one that only reads never does. */
  controlRoomWithoutSamples?: { pid: number; readOnly: boolean };
}

/** The memory of every process there are samples of. Writes nothing. */
export function readMemory(runtime: Runtime): RuntimeMemory {
  const memory: RuntimeMemory = recordedMemory(runtime.home, Date.now());
  // Whose samples there are is not known then.
  if (memory.unreadable === true) return memory;
  const sampled = new Set(
    memory.processes.filter(({ running }) => running).map(({ pid }) => pid),
  );
  const runner = runtime.machine.runtimeProcess();
  if (runner?.alive === true && !sampled.has(runner.pid))
    memory.runnerWithoutSamples = runner.pid;
  const { pid, readOnly = false } = readControlRoomState(runtime.env) ?? {};
  if (pid !== undefined && pidAlive(pid) && !sampled.has(pid))
    memory.controlRoomWithoutSamples = { pid, readOnly };
  return memory;
}

/** What the processes held from `from` to `to`, and what ran in them then. Writes nothing. */
export const readMoment = (
  runtime: Runtime,
  at: { from: number; to: number },
): MomentReading => recordedMoment(runtime.home, at, Date.now());
