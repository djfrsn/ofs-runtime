/**
 * The command that starts the task a person described: `ofs run` with the flags of docs/cli.md, each
 * argument quoted for a POSIX shell (sh, bash, zsh), and why a field cannot be in it. The rules are
 * the runtime's own (`src/deliver/tracker.ts`, `src/exec/task-name.ts`, `src/documents/types.ts`),
 * said here so that a mistake is seen before the command is run; the runtime still decides.
 */

/** What was typed into the page. */
export interface Entered {
  /** The id of the factory in the address. */
  readonly factory: string;
  readonly request: string;
  readonly ticket: string;
  readonly name: string;
  /** The path of the file with the acceptance criteria. */
  readonly criteria: string;
  /** The paths of the documents to attach, in the order they were added. */
  readonly attach: readonly string[];
}

/** A word every POSIX shell reads as itself, wherever it stands. */
const PLAIN = /^[A-Za-z0-9_][A-Za-z0-9_.:@/+,-]*$/;

/** One argument as a shell reads it back, whatever it holds: in single quotes unless it is plain. */
export const quoted = (word: string) =>
  PLAIN.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;

/** An option with its value. One that begins with a dash is joined, so it is not read as an option. */
const option = (flag: string, value: string) =>
  value.startsWith("-")
    ? `${flag}=${quoted(value)}`
    : `${flag} ${quoted(value)}`;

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
  const { length } = [...name];
  if (length > NAME_MAX)
    return `A name is at most ${NAME_MAX} characters; this one has ${length}.`;
  return undefined;
}

const DOCUMENTS = [".html", ".htm", ".md", ".txt"];

/** Why a file could not be attached, or undefined. */
export function attachProblem(
  path: string,
  attached: readonly string[],
): string | undefined {
  if (path === "") return "Type the path of a file.";
  const lower = path.toLowerCase();
  if (!DOCUMENTS.some((ending) => lower.endsWith(ending)))
    return "A document is an .html, .htm, .md or .txt file.";
  if (attached.includes(path)) return "This file is attached already.";
  return undefined;
}

/** Each field as it goes into the command: without the space around it. */
export function trimmed(entered: Entered): Entered {
  return {
    factory: entered.factory,
    request: entered.request.trim(),
    ticket: entered.ticket.trim(),
    name: entered.name.trim(),
    criteria: entered.criteria.trim(),
    attach: entered.attach,
  };
}

export interface Problems {
  readonly ticket: string | undefined;
  readonly name: string | undefined;
}

export function problemsOf(entered: Entered): Problems {
  const { ticket, name } = trimmed(entered);
  return { ticket: ticketProblem(ticket), name: nameProblem(name) };
}

/** The arguments `ofs run` is given, in the order of the command. */
export function argumentsOf(entered: Entered): string[] {
  const { factory, request, ticket, name, criteria, attach } = trimmed(entered);
  const flags = [
    option("--factory", factory),
    ...(ticket === "" ? [] : [option("--ticket", ticket)]),
    ...(name === "" ? [] : [option("--name", name)]),
    ...(criteria === "" ? [] : [option("--criteria", criteria)]),
    ...attach.map((path) => option("--attach", path)),
  ];
  // A request that begins with a dash would be read as an option: it stands last, after `--`.
  return request.startsWith("-")
    ? [...flags, "--", quoted(request)]
    : [quoted(request), ...flags];
}

/** The command, or undefined while there is no request or a field would be refused. */
export function commandOf(entered: Entered): string | undefined {
  const { ticket, name } = problemsOf(entered);
  if (entered.request.trim() === "") return undefined;
  if (ticket !== undefined || name !== undefined) return undefined;
  return ["ofs", "run", ...argumentsOf(entered)].join(" ");
}
