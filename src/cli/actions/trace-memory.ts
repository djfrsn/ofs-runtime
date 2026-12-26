/**
 * The work of `ofs trace --memory`: the memory of the runtime's own processes, when it jumped, and
 * what ran in a process then (docs/telemetry.md). A number is always that of the whole process.
 */
import {
  readMemory,
  readMoment,
  type RuntimeMemory,
} from "../../runtime/memory.js";
import type { Hole } from "../../telemetry/jumps.js";
import type {
  MomentReading,
  ProcessJump,
  ProcessMemory,
  ProcessMoment,
  ProcessName,
  RanThen,
} from "../../telemetry/memory-read.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";
import { durationText } from "./show-times.js";
import { factsText, HOW, LISTED, sizeText, type TraceFlags } from "./trace.js";

const KINDS = { runner: "runner", "control-room": "control room" } as const;

const mb = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

/** As `--at` takes it. */
const time = (at: number): string => new Date(at).toISOString();

const nameText = ({ kind, pid, build }: ProcessName): string =>
  `${KINDS[kind]} ${pid} (${build})`;

const more = (left: number, what: string): string =>
  left > 0 ? `  (${left} ${what}: --json)\n` : "";

/** What is missing of a process: the last hole, and how many there are before it. */
function missingText(missing: readonly Hole[]): string {
  const last = missing.at(-1);
  if (last === undefined) return "";
  const { from, to } = last;
  const until = to === undefined ? "until now" : `to ${time(to)}`;
  const earlier =
    missing.length > 1 ? `, and ${missing.length - 1} times before` : "";
  return `    samples are missing from ${time(from)} ${until}${earlier}\n`;
}

function processText(memory: ProcessMemory): string {
  const { running, last, highest, missing } = memory;
  const now = running ? "now" : `ended, last at ${time(last.at)}`;
  return `  ${nameText(memory)}: ${now} ${mb(last.rss)} (heap ${mb(last.heap)}), highest ${mb(highest.rss)} at ${time(highest.at)}\n${missingText(missing)}`;
}

function ranLine(span: RanThen, now: number): string {
  const { task, name, startedAt, durationMs, end = "ok" } = span;
  const took = durationText(durationMs ?? Math.max(0, now - startedAt));
  const how = durationMs === undefined ? ", running" : HOW[end];
  return `      ${task === undefined ? "" : `${task} `}${name}${factsText(span)}: ${took}${sizeText(span)}${how}\n`;
}

/** What ran then: the steps of tasks, and of what is not one the longest first. */
function ranText(ran: readonly RanThen[], now: number): string {
  if (ran.length === 0)
    return "    no recorded operation ran in the process then\n";
  const took = ({ startedAt, durationMs }: RanThen) =>
    durationMs ?? now - startedAt;
  const steps = ran.filter(({ name }) => name === "step.run");
  const others = ran
    .filter(({ name }) => name !== "step.run")
    .toSorted((a, b) => took(b) - took(a));
  const lines = [...steps, ...others.slice(0, LISTED)].map((span) =>
    ranLine(span, now),
  );
  const left = others.length - LISTED;
  return `    ran in the process then:\n${lines.join("")}${left > 0 ? `      (${left} shorter: --json)\n` : ""}`;
}

const jumpText = (jump: ProcessJump, now: number): string =>
  `  ${time(jump.to.at)} ${nameText(jump)}: from ${mb(jump.before)} to ${mb(jump.after)}\n${ranText(jump.ran, now)}`;

function notes(memory: Omit<RuntimeMemory, "processes" | "jumps">): string {
  const { unreadable, unwritable } = memory;
  const { runnerWithoutSamples: runner, controlRoomWithoutSamples: room } =
    memory;
  const lines: string[] = [];
  if (unreadable === true)
    lines.push("samples are missing: telemetry.db cannot be read");
  if (unwritable === true)
    lines.push("samples are missing: telemetry.db cannot be written");
  const why =
    "it has only just started, it cannot write telemetry.db, recording is off, or its build is from before memory was recorded";
  if (runner !== undefined)
    lines.push(
      `samples are missing of the runner that runs now (${runner}): ${why}`,
    );
  if (room?.readOnly === true)
    lines.push(`control room ${room.pid}: not recorded, it only reads`);
  else if (room !== undefined)
    lines.push(
      `samples are missing of the control room that runs now (${room.pid}): ${why}`,
    );
  return lines.map((line) => `  ${line}\n`).join("");
}

/** Said when no control room is known to run: one of `ofs ui` that only reads leaves no trace. */
const UNKNOWN_ROOM =
  "  a control room of ofs ui --read-only is not recorded, and would not be listed\n";

function renderMemory(memory: RuntimeMemory, now: number): string {
  const { processes, jumps, ...rest } = memory;
  // Nothing more is known then: not whether there are samples, and not whether there was a jump.
  if (rest.unreadable === true)
    return `memory of the runtime's processes\n${notes(rest)}`;
  const roomKnown =
    rest.controlRoomWithoutSamples !== undefined ||
    processes.some(({ kind, running }) => running && kind === "control-room");
  const shown = processes.filter(
    ({ running }, index) => running || index < LISTED,
  );
  const none =
    "  no samples: no runner and no control room has recorded its memory, or longer ago than it is kept\n";
  const lines = [
    "memory of the runtime's processes\n",
    notes(rest),
    processes.length === 0 ? none : shown.map(processText).join(""),
    more(processes.length - shown.length, "that ended before"),
    roomKnown ? "" : UNKNOWN_ROOM,
    jumps.length === 0 ? "no jumps\n" : "jumps, of a whole process\n",
    ...jumps.slice(0, LISTED).map((jump) => jumpText(jump, now)),
    more(jumps.length - LISTED, "older"),
  ];
  return lines.join("");
}

function momentText(moment: ProcessMoment, now: number): string {
  const { lowest, highest, ran } = moment;
  const held =
    lowest.rss === highest.rss
      ? mb(highest.rss)
      : `${mb(lowest.rss)} to ${mb(highest.rss)}`;
  return `  ${nameText(moment)}: ${held}, the whole process\n${ranText(ran, now)}`;
}

function renderMoment(reading: MomentReading, now: number): string {
  const { from, to, processes, ...rest } = reading;
  const at = from === to ? time(from) : `${time(from)} to ${time(to)}`;
  const none = "  samples are missing: no process has any of that time\n";
  const head = `memory at ${at}\n${notes(rest)}`;
  if (rest.unreadable === true) return head;
  return `${head}${processes.length === 0 ? none : processes.map((one) => momentText(one, now)).join("")}`;
}

/** The time of `--at`; undefined when it is none. */
function momentOf(text: string): { from: number; to: number } | undefined {
  const [from = NaN, to = from, ...rest] = text
    .split("/")
    .map((part) => Date.parse(part));
  return rest.length === 0 && from <= to ? { from, to } : undefined;
}

export async function memoryAction(
  context: CliContext,
  { at, json: asJson }: TraceFlags,
): Promise<void> {
  const { io } = context;
  const moment = at === undefined ? undefined : momentOf(at);
  if (at !== undefined && moment === undefined) {
    io.stderr(
      `error: --at takes an ISO date and time, or two as <from>/<to>, not ${JSON.stringify(at)}\n`,
    );
    context.setExitCode(EXIT.usage);
    return;
  }
  await withRuntime(context, (runtime) => {
    const now = Date.now();
    if (moment === undefined) {
      const memory = readMemory(runtime);
      if (asJson === true) json(io, memory);
      else io.stdout(renderMemory(memory, now));
    } else {
      const reading = readMoment(runtime, moment);
      if (asJson === true) json(io, reading);
      else io.stdout(renderMoment(reading, now));
    }
    return EXIT.ok;
  });
}
