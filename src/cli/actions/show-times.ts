/**
 * The text of `ofs show <task> --times`: one line per stage visit with where its time went, and
 * under it the commands that took the most time (docs/cli.md). The numbers are `taskTimes`'s
 * (`src/exec/times.ts`); with `--json` they are printed as they are.
 *
 * A command an agent wrote as a page of shell is one line here, cut so that the line fits a
 * terminal, with `…` where it was cut; `--wide` and `--json` print it whole (395).
 */
import type { CommandTime } from "../../exec/command-times.js";
import type { TaskTimes, TimesRow } from "../../exec/times.js";
import { cutToWidth, displayWidth } from "../text-width.js";

/** How many commands the text lists; `--json` has them all. */
const TOP_COMMANDS = 10;

/**
 * A command's line is cut to this many cells of a terminal, the indent and what follows the
 * command included. Cells, not characters: a command written in letters a terminal draws two
 * cells wide is cut to half as many of them (`text-width.ts`, 395).
 */
const LINE_WIDTH = 80;

/** However wide the rest of a line is, this much of the command is still shown. */
const MIN_COMMAND = 24;

/** What `renderTaskTimes` prints differently. */
export interface TimesTextOptions {
  /** `--wide`: print every command whole, however long (the table then wraps). */
  wide?: boolean;
  /** The task's ticket key, so a reader who looked it up by key sees which task they got. */
  ticket?: string;
}

/** A command as one line, and whether that line is the whole command or was cut. */
interface OneLine {
  text: string;
  cut: boolean;
}

/** Every control character: C0, the escape and delete, and the C1 block. */
const CONTROL = /\p{Cc}/gu;

/** `^[` for the escape character, `^?` for delete: a control character in caret notation. */
function caret(character: string): string {
  const code = character.codePointAt(0) ?? 0;
  if (code < 0x20) return `^${String.fromCharCode(code + 0x40)}`;
  return "^?";
}

/**
 * A command on one line, printable: its runs of blanks (spaces, tabs, newlines) made one, and
 * every other control character written as `^[` instead of sent to the terminal. A command is
 * text an agent wrote, and a report of a task that is running prints it **before** anything ran
 * it: an escape sequence in it must not move the cursor, colour the table or clear the screen
 * (395). `--json` carries the command as it was, byte for byte.
 */
function printable(command: string): string {
  return command.replaceAll(/\s+/g, " ").trim().replaceAll(CONTROL, caret);
}

/**
 * A command as one line: printable, and unless `wide` cut with `…` so that the line fits a
 * terminal, `rest` being the width of everything else on that line (the indent included). Width
 * is counted in cells, and the cut falls between the things a terminal draws.
 */
function oneLine(command: string, rest: number, wide: boolean): OneLine {
  const line = printable(command);
  const room = Math.max(MIN_COMMAND, LINE_WIDTH - rest);
  if (wide || displayWidth(line) <= room) return { text: line, cut: false };
  return { text: cutToWidth(line, room), cut: true };
}

/** A duration for a person: `850 ms`, `12.3 s`, `9 min 2 s`, `1 h 5 min`. */
export function durationText(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 3600)
    return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** A column of the table: its title and the cell of a row. */
interface Column {
  title: string;
  cell: (row: TimesRow) => string;
}

const time = (pick: (row: TimesRow) => number) => (row: TimesRow) =>
  durationText(pick(row));

/**
 * The columns, in the order the time is split. `not split` is there only when a turn did not say
 * how long its tool calls took, and `commands` only when the task ran a command of its own.
 */
function columns(task: TimesRow): Column[] {
  const all: (Column | undefined)[] = [
    { title: "wall", cell: time((r) => r.wallMs) },
    { title: "agent", cell: time((r) => r.agentMs) },
    { title: "model", cell: time((r) => r.modelMs) },
    { title: "tools", cell: time((r) => r.toolMs) },
    task.unsplitMs > 0
      ? { title: "not split", cell: time((r) => r.unsplitMs) }
      : undefined,
    { title: "checks", cell: time((r) => r.checksMs) },
    task.commandsMs > 0
      ? { title: "commands", cell: time((r) => r.commandsMs) }
      : undefined,
    { title: "gate open", cell: time((r) => r.gateMs) },
    { title: "no runner", cell: time((r) => r.noRunnerMs) },
    { title: "runtime", cell: time((r) => r.runtimeMs) },
  ];
  return all.filter((column) => column !== undefined);
}

/** The rows of the table as lines, every column as wide as its widest cell. */
function table(names: string[], rows: TimesRow[], cols: Column[]): string {
  const cells = [
    ["", ...cols.map((c) => c.title)],
    ...rows.map((row, i) => [names[i] ?? "", ...cols.map((c) => c.cell(row))]),
  ];
  const widths = cells[0]?.map((_, column) =>
    Math.max(...cells.map((line) => line[column]?.length ?? 0)),
  );
  return cells
    .map((line) =>
      line
        .map((cell, column) =>
          column === 0
            ? cell.padEnd(widths?.[column] ?? 0)
            : cell.padStart(widths?.[column] ?? 0),
        )
        .join("  ")
        .trimEnd(),
    )
    .map((line) => `  ${line}\n`)
    .join("");
}

/**
 * `npm run check: 12 runs, 9 min 2 s`, and how many of the runs that time is of when not all. A
 * run of the turn that is running says so (`1 still running`), since its time is counted to the
 * moment of the report and grows. What follows the command is kept short, so that the command
 * always keeps its share of the line.
 */
function commandLine(c: CommandTime, wide: boolean): OneLine {
  const runs = `${c.runs} run${c.runs === 1 ? "" : "s"}`;
  const counted = c.timedRuns + (c.runningRuns ?? 0);
  const of =
    counted === c.runs
      ? ""
      : ` of ${counted} timed run${counted === 1 ? "" : "s"}`;
  const still =
    c.runningRuns === undefined ? "" : `, ${c.runningRuns} still running`;
  const full =
    counted === 0
      ? `${runs}, time not recorded`
      : `${runs}, ${durationText(c.ms)}${of}${still}`;
  // 6: the four spaces of the indent and the `: ` after the command. A task with so many runs
  // of one command that even this would not leave the command its share drops the `of ...` part.
  const rest =
    full.length + 6 + MIN_COMMAND > LINE_WIDTH && of !== ""
      ? `${runs}, ${durationText(c.ms)}${still}`
      : full;
  const command = oneLine(c.command, displayWidth(rest) + 6, wide);
  return { text: `    ${command.text}: ${rest}\n`, cut: command.cut };
}

/**
 * The commands the text lists: the `TOP_COMMANDS` that took the most time, and **every command
 * the running turn has not ended**, however little time it has taken so far. A person looking at
 * a task that is running came for exactly those, and ten finished commands can each have taken
 * longer than the one that has been going for a minute (394).
 */
function listed(commands: readonly CommandTime[]): CommandTime[] {
  const top = commands.slice(0, TOP_COMMANDS);
  const running = commands
    .slice(TOP_COMMANDS)
    .filter((command) => command.runningRuns !== undefined);
  return [...top, ...running];
}

function commandLines(commands: readonly CommandTime[], wide: boolean): string {
  if (commands.length === 0)
    return "  commands of the agents' tool calls: none recorded\n";
  const shown = listed(commands);
  const left = commands.length - shown.length;
  const more = left > 0 ? `    (${left} more: --json lists them all)\n` : "";
  const lines = shown.map((command) => commandLine(command, wide));
  const cut = lines.some((line) => line.cut)
    ? " (a long command is cut to one line: --wide or --json prints it whole)"
    : "";
  return `  commands of the agents' tool calls, by time${cut}:\n${lines.map((line) => line.text).join("")}${more}`;
}

/**
 * The runtime's checks. Their commands are printed whole: a check's command is written in the
 * factory file by a person, not by an agent in the middle of a turn (395).
 */
function checkLines(times: TaskTimes): string {
  if (!times.checks.length) return "";
  return (
    "  runtime checks, by time:\n" +
    times.checks
      .map(({ stage, name, runs, ms, command }) => {
        const failures = runs.filter((run) => !run.passed).length;
        return `    ${stage}/${name}: ${runs.length} run${runs.length === 1 ? "" : "s"}, ${failures} failed, ${durationText(ms)} (${printable(command)})\n`;
      })
      .join("")
  );
}

/**
 * The target syncs of delivering stages (docs/delivery.md): runtime time, so the table already
 * counts them in the runtime's column; this says which part was a sync and which part the fetch.
 */
function syncLines(times: TaskTimes): string {
  if (times.syncs.length === 0) return "";
  const lines = times.syncs.map((s) => {
    const fetch =
      s.fetchMs === undefined
        ? ""
        : `, ${durationText(s.fetchMs)} of it the fetch`;
    const merged = s.merged === undefined ? "" : ` as ${s.merged.slice(0, 12)}`;
    const target = s.target === undefined ? "" : ` (${s.target.slice(0, 12)})`;
    return `    ${s.stage} #${s.visit} attempt ${s.attempt}: ${s.outcome} ${s.base ?? "the target"}${target}${merged}, ${durationText(s.durationMs)}${fetch}\n`;
  });
  return `  target syncs (runtime steps, in the runtime's time):\n${lines.join("")}`;
}

/**
 * The turn that was running when the report was made: since when, how long so far, and the tool
 * calls its runner had recorded by then (394). Everything that has ended is still
 * counted to the event that ended it (decision 384); this turn alone is counted to now.
 */
function runningLine(times: TaskTimes): string {
  const running = times.running;
  if (running === undefined) return "";
  const tools =
    running.toolMs === undefined
      ? "no tool call of it carries times"
      : `${durationText(running.toolMs)} of it in tool calls`;
  const open =
    running.openToolCalls > 0 ? `, ${running.openToolCalls} not ended` : "";
  // Only said when there is one: a turn that has just started has no command to point at, and
  // neither has one whose calls are reads and edits.
  const inTable = times.commands.some(
    (command) => command.runningRuns !== undefined,
  )
    ? ", and its commands are in the table below"
    : "";
  return `  a turn is running: it started at ${running.startedAt} in session ${running.sessionKey} and has run ${durationText(running.ms)} so far, measured to the time of this report (${running.reportedAt}); ${running.toolCalls} tool call${running.toolCalls === 1 ? "" : "s"} recorded so far${open}, ${tools}${inTable}. Everything that has ended is counted to the event that ended it\n`;
}

/** What the table cannot say for this task, in words. */
function notes(times: TaskTimes): string {
  const { task, turnsWithoutTimes } = times;
  const lines: string[] = [];
  if (turnsWithoutTimes > 0)
    lines.push(
      `times inside turns were not recorded for ${turnsWithoutTimes} of ${task.turns} turns (a log written before the runtime recorded them): their agent time is the time between the turn's two events, and it is not split into model and tools`,
    );
  if (task.turnsUnfinished > 0)
    lines.push(
      `${task.turnsUnfinished} turn${task.turnsUnfinished === 1 ? "" : "s"} did not return (cut by a limit, failed or stopped): the time up to the event that ended each is agent time, and it is not split`,
    );
  if (task.unsplitMs > 0 && lines.length === 0)
    lines.push(
      "not split: agent time of turns whose tool calls carry no times, so it is neither the model's nor the tools'",
    );
  return lines.map((line) => `  ${line}\n`).join("");
}

/**
 * The head of the report: the task as it is named (its id, with its ticket key when it carries
 * one), its wall time and the two moments it is measured between.
 */
function headLine(task: string, times: TaskTimes): string {
  const wall = durationText(times.task.wallMs);
  const span =
    times.running === undefined
      ? `${times.endedAt} (its first and last event)`
      : `${times.running.reportedAt} (its first event and the time of this report: a turn is running)`;
  return `${task}: ${wall} from ${times.startedAt} to ${span}\n`;
}

/** The report of `ofs show <task> --times`. */
export function renderTaskTimes(
  taskId: string,
  times: TaskTimes,
  options: TimesTextOptions = {},
): string {
  const task =
    options.ticket === undefined
      ? `task ${taskId}`
      : `task ${taskId} (ticket ${options.ticket})`;
  if (times.startedAt === undefined || times.endedAt === undefined)
    return `${task}: no event yet\n`;
  const wide = options.wide === true;
  const names = [
    "task",
    "before the first stage",
    ...times.visits.map((v) => `${v.stage ?? "?"} #${v.visit ?? 1}`),
  ];
  const rows = [times.task, times.beforeFirstStage, ...times.visits];
  const running =
    times.task.turnsRunning > 0 ? `, ${times.task.turnsRunning} running` : "";
  return `${headLine(task, times)}${table(
    names,
    rows,
    columns(times.task),
  )}  ${times.task.turns} agent turn${times.task.turns === 1 ? "" : "s"}${running}, ${times.task.checks} check run${times.task.checks === 1 ? "" : "s"}\n${runningLine(times)}${notes(times)}${checkLines(times)}${syncLines(times)}${commandLines(times.commands, wide)}`;
}
