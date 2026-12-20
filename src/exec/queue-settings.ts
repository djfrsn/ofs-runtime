/**
 * `queue` on a check, on a command stage's `x-ofs.run` and on a gate's `x-ofs.openIf`: the name
 * of the queue whose slot that command takes, or `none` when it takes no slot.
 *
 * One key answers both questions a factory has — whether the command is heavy and which queue it
 * belongs to — so a factory never writes two settings that can contradict each other
 * (docs/execution.md, decision D-queue-2).
 */
import { z } from "zod";
import { NO_QUEUE, QUEUE_NAME } from "./queue-types.js";

/** `ofs validate` refuses anything else; this reader still refuses to guess at a value. */
const QueueValue = z
  .string()
  .refine((v) => v === NO_QUEUE || QUEUE_NAME.test(v));

/**
 * The queue of one command, or undefined when it takes no slot. `fallback` is what the command
 * is when it names no queue: `heavy` for a check, nothing for a command stage and an `openIf`.
 */
export function commandQueue(
  value: unknown,
  where: string,
  fallback: string | undefined,
): string | undefined {
  if (value === undefined || value === null) return fallback;
  const name = QueueValue.safeParse(value);
  if (!name.success) {
    throw new Error(
      `${where} must be ${NO_QUEUE} or a queue name (lower case letters, digits and -)`,
    );
  }
  return name.data === NO_QUEUE ? undefined : name.data;
}
