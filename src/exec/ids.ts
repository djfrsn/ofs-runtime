import { randomInt } from "node:crypto";

/** Lowercase letters and digits without look-alikes (no 0/o, 1/l/i). Easy to read aloud and type. */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** A short random id such as `t-k3m9qa`. 31^6 (about 887 million) values per prefix. */
export function shortId(prefix: string, length = 6): string {
  let out = "";
  for (let i = 0; i < length; i += 1)
    out += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}-${out}`;
}

export const TASK_ID_PATTERN = /^t-[a-z0-9]{4,16}$/;
export const GATE_ID_PATTERN = /^g-[a-z0-9]{4,16}$/;

/** Run id of a task's root scope. */
export function rootRunId(taskId: string): string {
  return `${taskId}/root`;
}

/** The key of the one conversation a worker has in a task. */
export function workerSessionKey(taskId: string, worker: string): string {
  return `${taskId}:${worker}`;
}

/** The key of the conversation one visit of a stage has to itself (`x-ofs.session: fresh`). */
export function visitSessionKey(
  taskId: string,
  worker: string,
  visit: { stage: string; visit: number },
): string {
  return `${workerSessionKey(taskId, worker)}:${visit.stage}@${visit.visit}`;
}
