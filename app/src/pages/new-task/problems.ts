/**
 * Why a key or a name would be refused. The rules are the runtime's own
 * (`src/deliver/tracker.ts`, `src/exec/task-name.ts`), said here so that a mistake is seen before the
 * task is started; the runtime still decides.
 */

const TICKET_MAX = 64;
const TICKET = /^[A-Za-z0-9_#.-]+$/;
const DEVICE = /^(?:CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³])\./i;
const TASK_ID = /^t-[a-z0-9]{4,16}$/;

/** Why a ticket key would be refused, or undefined. */
export function ticketProblem(key: string): string | undefined {
  if (key === "") return undefined;
  if (key.length > TICKET_MAX)
    return `A key is at most ${TICKET_MAX} characters; this one has ${key.length}.`;
  if (!TICKET.test(key)) return "Use letters, digits, . - _ and # only.";
  if (key.startsWith(".") || key.includes(".."))
    return "A key does not begin with a dot and has no two dots in a row.";
  if (DEVICE.test(key))
    return "A key does not begin with a device name of Windows and a dot (CON., NUL., COM1.).";
  if (TASK_ID.test(key))
    return "This is shaped like a task id, so it could not name its task.";
  return undefined;
}

const NAME_MAX = 100;
// Built from a string: U+2028 and U+2029 end a line of source.
const NOT_ONE_LINE = new RegExp(
  "[\\p{Cc}\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]",
  "u",
);

/** Why a name would be refused, or undefined. */
export function nameProblem(name: string): string | undefined {
  if (name === "") return undefined;
  if (NOT_ONE_LINE.test(name)) return "A name is one line of plain text.";
  const { length } = Array.from(name);
  if (length > NAME_MAX)
    return `A name is at most ${NAME_MAX} characters; this one has ${length}.`;
  return undefined;
}

export interface Problems {
  readonly ticket: string | undefined;
  readonly name: string | undefined;
}

/** What is wrong with the fields as they are sent: without the space around them. */
export const problemsOf = (typed: {
  readonly ticket: string;
  readonly name: string;
}): Problems => ({
  ticket: ticketProblem(typed.ticket.trim()),
  name: nameProblem(typed.name.trim()),
});
