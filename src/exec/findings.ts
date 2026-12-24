/**
 * The findings a command printed (docs/guarantees.md): a check or a command stage that declares
 * `findings: true` prints the published format on standard output. The runtime reads it, keeps it
 * as one event and shows the last run's on the task. It decides nothing by it: what a broken
 * guarantee means is the exit code's and the blueprint's.
 */
import { z } from "zod";
import type { CommandResult } from "./commands.js";
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type OfsEvent,
  type PayloadMap,
} from "./events.js";
import type { Finding } from "./events/findings.js";
import type { Store } from "./store.js";

/** An output longer than this many characters is not read: the task's log holds what is. */
const MAX_FINDINGS_OUTPUT = 128 * 1024;

/** How much of standard output a run keeps apart to be read as findings; none by default. */
export const findingsLimit = (
  declared: boolean | undefined,
): number | undefined => (declared === true ? MAX_FINDINGS_OUTPUT : undefined);

const FindingEntry = z.object({
  id: z.string().min(1),
  kind: z.enum(["budget", "ratchet", "replay", "stress"]),
  status: z.enum(["kept", "broken", "error"]),
  says: z.string(),
  before: z.number().nullable().optional(),
  beforeReason: z.string().optional(),
  measured: z.number().nullable(),
  limit: z.number().optional(),
  pin: z.number().nullable().optional(),
  unit: z.string(),
  message: z.string(),
  command: z.string(),
  seconds: z.number(),
});

/** The published format, version 1. A key it does not have is left out of the record. */
const Answer = z.object({
  version: z.literal(1),
  base: z.string().optional(),
  findings: z.array(FindingEntry),
  errors: z.array(z.string()),
});

type Recorded = PayloadMap["findings.recorded"];
type Read = Pick<Recorded, "base" | "findings" | "errors" | "unreadable">;

const unreadable = (why: string): Read => ({
  findings: [],
  errors: [],
  unreadable: why,
});

/** What a command printed on standard output, as findings or as why it is none. */
function readFindings(stdout: CommandResult["stdout"]): Read {
  if (stdout?.overflow === true)
    return unreadable(
      `the output is longer than ${MAX_FINDINGS_OUTPUT} characters`,
    );
  const text = stdout?.text.trim() ?? "";
  if (text === "")
    return unreadable("the command printed nothing on standard output");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return unreadable("the output is not one JSON object");
  }
  const answer = Answer.safeParse(value);
  if (answer.success) {
    const { base, findings, errors } = answer.data;
    return base === undefined
      ? { findings, errors }
      : { base, findings, errors };
  }
  const [issue] = answer.error.issues;
  const at = issue?.path.map(String).join(".") ?? "";
  return unreadable(
    `the output is not findings of version 1${at === "" ? "" : ` (at ${at})`}: ${issue?.message ?? "not valid"}`,
  );
}

/** The run whose output is findings. */
interface FindingsRun {
  kind: Recorded["kind"];
  name: string;
  visit: number;
  /** Whether the check or the command declares `findings: true`. */
  declared: boolean | undefined;
  result: CommandResult;
  context: EventContext;
}

/** The event of a run that declares findings; none for any other. */
export function findingsEvents(run: FindingsRun): NewEvent[] {
  if (run.declared !== true) return [];
  const { visit, kind, name, context } = run;
  const read = readFindings(run.result.stdout);
  return [
    newEvent("findings.recorded", { visit, kind, name, ...read }, context),
  ];
}

/**
 * What a failed check sends back to its agent: its output, or, when the kept tail of the output
 * no longer holds the whole answer, the findings that are not kept, so that none is cut off.
 */
export function checkDetails(
  result: CommandResult,
  events: readonly NewEvent[],
): string {
  const recorded = events.find((e) => e.type === "findings.recorded");
  if (
    recorded === undefined ||
    result.output.includes(result.stdout?.text ?? "")
  )
    return result.output;
  const lines = recorded.payload.findings
    .filter(({ status }) => status !== "kept")
    .map(({ id, status, message }) => `${status}: ${id}: ${message}`);
  return lines.length === 0 ? result.output : lines.join("\n");
}

/** The last run's findings of a task, and how many runs there were. */
export interface TaskFindings extends Recorded {
  /** How many runs of the task recorded findings, or an output that could not be read. */
  runs: number;
  /** When the last of them was recorded, and by which stage. */
  at: string;
  stage?: string;
}

/** The field of a task's detail; a task without any findings does not have it. */
interface FindingsField {
  findings?: TaskFindings;
}

/** The findings of a task's log. */
export function taskFindings(store: Store, taskId: string): FindingsField {
  const events = store.eventsOf(taskId, ["findings.recorded"]);
  const last = events.at(-1);
  if (last === undefined) return {};
  const findings: TaskFindings = {
    runs: events.length,
    at: last.time,
    ...last.payload,
  };
  if (last.stage !== undefined) findings.stage = last.stage;
  return { findings };
}

/** Text of a command's own output on one line of a terminal, without control characters. */
const oneLine = (text: string): string =>
  text.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();

/** `2 kept, 1 broken`, or why there are no findings. */
function countsText(p: Recorded): string {
  if (p.unreadable !== undefined)
    return `could not be read: ${oneLine(p.unreadable)}`;
  if (p.errors.length > 0)
    return `nothing was run: ${oneLine(p.errors.join("; "))}`;
  const counts = (
    [
      ["kept", "kept"],
      ["broken", "broken"],
      ["error", "with an error"],
    ] as const
  ).flatMap(([status, word]) => {
    const n = p.findings.filter((f) => f.status === status).length;
    return n === 0 ? [] : [`${n} ${word}`];
  });
  return counts.length === 0 ? "none" : counts.join(", ");
}

/** The line of `ofs log`; undefined for every other event. */
export function describeFindingsEvent(e: OfsEvent): string | undefined {
  if (e.type !== "findings.recorded") return undefined;
  return `findings of ${e.payload.name}: ${countsText(e.payload)}`;
}

/** One finding with its numbers: before, now, and the limit or the pin. */
function findingText(f: Finding): string {
  const number = (value: number | null | undefined): string =>
    value === null || value === undefined ? "none" : `${value} ${f.unit}`;
  const parts = [`now ${number(f.measured)}`];
  if (f.before !== undefined) parts.unshift(`before ${number(f.before)}`);
  parts.push(
    f.pin === undefined ? `limit ${number(f.limit)}` : `pin ${number(f.pin)}`,
  );
  const why = f.beforeReason === undefined ? "" : ` ${f.beforeReason}`;
  return oneLine(
    `${f.status}: ${f.id}: ${parts.join(", ")}. ${f.message}${why}`,
  );
}

/** The findings of a task as `ofs show` prints them; "" for a task without any. */
export function findingsText(found: TaskFindings | undefined): string {
  if (found === undefined) return "";
  const where = found.name.startsWith("check ")
    ? `${found.name} of stage ${found.stage ?? "?"}`
    : found.name;
  const base =
    found.base === undefined
      ? ""
      : `, before is at ${oneLine(found.base).slice(0, 12)}`;
  const head = `  findings (run ${found.runs}, ${where}, visit ${found.visit}, at ${found.at}${base}): ${countsText(found)}\n`;
  return head + found.findings.map((f) => `    ${findingText(f)}\n`).join("");
}
