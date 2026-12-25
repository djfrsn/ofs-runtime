/** What `ofs start` prints of a poll that ran, in one line, and why its command failed. */
import { actorText } from "../exec/actor.js";
import type { CommandResult } from "../exec/commands.js";
import type { PollRecord } from "../exec/poll-types.js";
import type { PollTrigger } from "../load/poll.js";
import type { RegisteredFactory } from "../registry/config.js";
import { claimsText, skippedText } from "./work-source.js";

/** Most characters of standard output a poll may print. */
export const MAX_STDOUT_CHARS = 1_000_000;

/** Characters of a failed poll's output kept in its record. */
const OUTPUT_TAIL_CHARS = 2000;
/** And of what a poll said that listed nothing: as many as the control room shows. */
const WORDS_TAIL_CHARS = 4000;

/** Why a poll's command failed, or undefined when it ended with 0. */
export function commandFailure(
  result: CommandResult,
  timeoutMs: number,
): string | undefined {
  if (result.timedOut)
    return `the command timed out after ${timeoutMs / 1000}s`;
  if (result.exitCode === null) return "the command did not run to its end";
  if (result.exitCode !== 0)
    return `the command exited with code ${result.exitCode}`;
  if (result.stdout?.overflow === true)
    return `the command printed more than ${MAX_STDOUT_CHARS} characters`;
  return undefined;
}

/** The end of what a poll's command printed, when its record keeps it. */
export function keptOutput(
  { output }: CommandResult,
  failed: boolean,
  items: number,
): string | undefined {
  if (failed) return output.slice(-OUTPUT_TAIL_CHARS);
  // Without an item, all that it printed is what it said on standard error.
  const words = items === 0 ? output.trim() : "";
  return words === "" ? undefined : words.slice(-WORDS_TAIL_CHARS);
}

export const describePoll = (entry: RegisteredFactory, trigger: PollTrigger) =>
  `poll ${entry.name}/${trigger.automation}`;

/** The limit that kept an item back: `maxItems` when so many started, else `maxOpen`. */
const overLimit = (
  { maxItems, maxOpen }: PollTrigger,
  { started }: PollRecord,
): string =>
  maxOpen === undefined || started.length >= maxItems
    ? `over maxItems ${maxItems}`
    : `over maxOpen ${maxOpen}`;

/** One line for a poll that ran. */
export function pollLine(
  entry: RegisteredFactory,
  trigger: PollTrigger,
  poll: PollRecord,
): string {
  const asked =
    poll.asked === undefined ? "" : `, asked for by ${actorText(poll.asked)}`;
  const which = `${describePoll(entry, trigger)}${asked}`;
  if (poll.result === "failed")
    return [
      `${which} failed: ${poll.reason ?? ""}; nothing started${trigger.enabled ? ", polled again at its next due time" : ""}`,
      ...claimsText(poll.claims),
    ].join("; ");
  const started = poll.started.map((s) => `${s.taskId} (${s.key})`);
  const parts = [
    `${poll.items} item${poll.items === 1 ? "" : "s"}, ${poll.new} new`,
    `started ${started.length === 0 ? "none" : started.join(", ")}`,
  ];
  if (poll.held.length > 0)
    parts.push(
      `held for a later poll (${overLimit(trigger, poll)}): ${poll.held.join(", ")}`,
    );
  for (const r of poll.refused) parts.push(`refused ${r.key}: ${r.reason}`);
  if (poll.skipped !== undefined && poll.skipped.length > 0)
    parts.push(`skipped ${poll.skipped.map(skippedText).join(", ")}`);
  parts.push(...claimsText(poll.claims));
  return `${which}: ${parts.join("; ")}`;
}
