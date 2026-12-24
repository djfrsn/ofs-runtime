/**
 * The ticket of a task and the tracker a factory names (`x-ofs.tracker`, docs/delivery.md), and the
 * tag of the line that names a task (`x-ofs.taskTag`, at the end).
 *
 * No tracker is built in: the factory gives its name and the address a key is turned into, with
 * the key's place marked (`https://example.atlassian.net/browse/{key}`). The key belongs to the
 * task (`ofs run --ticket`, `start_task`'s `ticket`), is held to a strict pattern before it is
 * ever put into an address, and is percent-encoded there.
 */
import { z } from "zod";
import { TASK_ID_PATTERN } from "../exec/ids.js";
import type { EffectiveFactory, Json, JsonObject } from "../model/types.js";

/** Longest ticket key, in characters. */
const TICKET_KEY_MAX = 64;

/**
 * What a ticket key may be: letters, digits, `.`, `-`, `_` and `#`. The dot was added so a key
 * can name a slice of a plan (`0.2.5-2`, decision 402); it may not start the key and may not
 * be doubled, because the key is part of the task's branch name (`src/exec/task-branch.ts`) and
 * git refuses a ref whose component starts with a dot or holds `..`.
 */
const TICKET_KEY = /^[A-Za-z0-9_#.-]+$/;

/**
 * A key whose first dot-separated word is one of Windows' reserved device names. The branch of
 * such a key would be a loose ref whose file name starts with `CON.`, `NUL.` and so on, which
 * Windows reserves with any extension, so git cannot make the ref there (decision 402). Only a
 * key that holds a dot can run into it: `CON` alone gives the file `CON-t-k3m9qa`, which is a name
 * like any other, and keys without a dot were already valid before the dot was allowed.
 */
const DEVICE_PREFIX = /^(?:CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³])\./i;

/** The rule a key that does not fit is refused with, in one sentence for a person. */
export const TICKET_KEY_RULE = `a ticket key is letters, digits, ., -, _ and # (not a leading . and no ..), at most ${TICKET_KEY_MAX} characters, is not shaped like a task id, and does not start with a reserved device name and a dot (CON., NUL., COM1., ...)`;

/** Whether `key` may be used as a task's ticket (and put into a tracker's address or a ref). */
export function isTicketKey(key: string): boolean {
  return (
    key.length <= TICKET_KEY_MAX &&
    TICKET_KEY.test(key) &&
    !key.startsWith(".") &&
    !key.includes("..") &&
    !DEVICE_PREFIX.test(key)
  );
}

/**
 * Why `key` cannot be the ticket key of a new task, or undefined when it can. Checked at
 * `ofs run` and at `start_task`, before the task exists.
 *
 * A key shaped like a task id is refused outright: a key names a task wherever a task id does,
 * and the two are told apart by the task id pattern alone (decision 403), so such a key could
 * never name its own task.
 */
export function ticketKeyProblem(key: string): string | undefined {
  if (!isTicketKey(key)) return TICKET_KEY_RULE;
  if (TASK_ID_PATTERN.test(key))
    return `it is shaped like a task id (t- and 4 to 16 lower-case letters or digits), which is how a key is told apart from a task id wherever a task is named; ${TICKET_KEY_RULE}`;
  return undefined;
}

/** The tracker a factory names: how a ticket line reads and where its key points. */
export interface Tracker {
  /** The tracker's name, as the ticket line starts (`Jira: …`). */
  name: string;
  /** The address of a key, with `{key}` where the key goes. */
  url: string;
}

const TrackerValue = z.strictObject({
  name: z.string().min(1).max(40),
  url: z.string().min(1),
});

/** Whether the value is a YAML mapping. Its values are `Json` already, as every `ext` is. */
function isMapping(value: Json | undefined): value is JsonObject {
  return z.record(z.string(), z.unknown()).safeParse(value).success;
}

/**
 * What is wrong with a tracker's address, or undefined when it can hold a key: an https address
 * with exactly one `{key}`. Plain http is refused: a ticket link a reader follows from a pull
 * request should not be one a network can read or rewrite.
 */
export function trackerUrlProblem(url: string): string | undefined {
  const places = url.split("{key}").length - 1;
  if (places !== 1)
    return `it must hold the key's place exactly once as {key}, and it holds it ${places} time(s)`;
  let parsed: URL;
  try {
    parsed = new URL(url.replace("{key}", "KEY"));
  } catch {
    return "it is not a URL";
  }
  if (parsed.protocol !== "https:")
    return `it must be an https address, and its scheme is ${parsed.protocol.replace(":", "")}`;
  return undefined;
}

/**
 * The factory's `x-ofs.tracker`, or undefined when it names none. Throws when it is there and
 * cannot be read; `ofs validate` reports the same thing as `x-ofs/invalid-tracker`.
 */
export function factoryTracker(factory: EffectiveFactory): Tracker | undefined {
  const x = factory.ext["x-ofs"];
  const value = isMapping(x) ? x["tracker"] : undefined;
  if (value === undefined || value === null) return undefined;
  const parsed = TrackerValue.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      "x-ofs.tracker must be a mapping with a name and a url (the address of a key, with {key} where the key goes)",
    );
  }
  const problem = trackerUrlProblem(parsed.data.url);
  if (problem !== undefined)
    throw new Error(`x-ofs.tracker.url cannot hold a ticket key: ${problem}`);
  return { name: parsed.data.name, url: parsed.data.url };
}

/** The address of one key at the tracker, with the key percent-encoded. */
function ticketUrl(tracker: Tracker, key: string): string {
  return tracker.url.replace("{key}", encodeURIComponent(key));
}

/**
 * The description's ticket line: the tracker's name and the key as a link. A key the task has
 * with no tracker declared is text, because the runtime has no address to point it at; a task
 * without a key has no line at all.
 */
export function ticketLine(
  key: string | undefined,
  tracker: Tracker | undefined,
): string | undefined {
  if (key === undefined || !isTicketKey(key)) return undefined;
  if (tracker === undefined) return `Ticket: ${key}`;
  return `${tracker.name}: [${key}](${ticketUrl(tracker, key)})`;
}

// ----- x-ofs.taskTag: the tag of the line that names a task, `<tag>: <task id>` -----
// The last line of the description of a pull request, and what the runner looks for in the commits
// of a target branch (docs/cli.md "Resolved by the runtime"; D-task-tag-1). Here and not in a
// module of its own: every command that validates loads this file, and a module more is counted
// against each (test/cli/startup.test.ts).

/** The tag of a factory that names none. */
export const DEFAULT_TASK_TAG = "ofs-task";

/** What a tag is refused with, in one sentence for a person. */
export const TASK_TAG_RULE =
  "a tag holds letters, digits and hyphens only, and at least one of them";

const TaskTag = z.string().regex(/^[A-Za-z0-9-]+$/);

export const isTaskTag = (value: Json): boolean =>
  TaskTag.safeParse(value).success;

/**
 * The value of `x-ofs.taskTag`; undefined when the factory names no tag. Throws when it is there
 * and is no tag; `ofs validate` reports the same thing as `x-ofs/invalid-task-tag`.
 */
export function taskTagSetting(value: Json | undefined): string | undefined {
  if (value === undefined) return undefined;
  const parsed = TaskTag.safeParse(value);
  if (!parsed.success)
    throw new Error(`factory: x-ofs.taskTag is no tag: ${TASK_TAG_RULE}`);
  return parsed.data;
}
