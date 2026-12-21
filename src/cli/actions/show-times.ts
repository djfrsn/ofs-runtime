/**
 * The text of `ofs show <task> --times`: one line per stage visit with where its time went, and
 * under it the commands that took the most time (docs/cli.md). The numbers are `taskTimes`'s
 * (`src/exec/times.ts`); with `--json` they are printed as they are.
 */
import type { CommandTime, TaskTimes, TimesRow } from "../../exec/times.js";

/** How many commands the text lists; `--json` has them all. */
const TOP_COMMANDS = 10;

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

/** `npm run check: 12 runs, 9 min 2 s`, and how many of the runs that time is of when not all. */
function commandLine(c: CommandTime): string {
  const runs = `${c.runs} run${c.runs === 1 ? "" : "s"}`;
  if (c.timedRuns === 0)
    return `    ${c.command}: ${runs}, time not recorded\n`;
  const of =
    c.timedRuns === c.runs
      ? ""
      : ` (of the ${c.timedRuns} with a start and an end)`;
  return `    ${c.command}: ${runs}, ${durationText(c.ms)}${of}\n`;
}

function commandLines(commands: readonly CommandTime[]): string {
  if (commands.length === 0)
    return "  commands of the agents' tool calls: none recorded\n";
  const more =
    commands.length > TOP_COMMANDS
      ? `    (${commands.length - TOP_COMMANDS} more: --json lists them all)\n`
      : "";
  return `  commands of the agents' tool calls, by time:\n${commands
    .slice(0, TOP_COMMANDS)
    .map(commandLine)
    .join("")}${more}`;
}

function checkLines(times: TaskTimes): string {
  if (!times.checks.length) return "";
  return (
    "  runtime checks, by time:\n" +
    times.checks
      .map(({ stage, name, runs, ms, command }) => {
        const failures = runs.filter((run) => !run.passed).length;
        return `    ${stage}/${name}: ${runs.length} run${runs.length === 1 ? "" : "s"}, ${failures} failed, ${durationText(ms)} (${command.replaceAll(/\s+/g, " ")})\n`;
      })
      .join("")
  );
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

/** The report of `ofs show <task> --times`. */
export function renderTaskTimes(
  taskId: string,
  times: TaskTimes,
  /** The task's ticket key, so a reader who looked it up by key sees which task they got. */
  ticket?: string,
): string {
  const task =
    ticket === undefined
      ? `task ${taskId}`
      : `task ${taskId} (ticket ${ticket})`;
  if (times.startedAt === undefined || times.endedAt === undefined)
    return `${task}: no event yet\n`;
  const names = [
    "task",
    "before the first stage",
    ...times.visits.map((v) => `${v.stage ?? "?"} #${v.visit ?? 1}`),
  ];
  const rows = [times.task, times.beforeFirstStage, ...times.visits];
  return `${task}: ${durationText(times.task.wallMs)} from ${times.startedAt} to ${times.endedAt} (its first and last event)\n${table(
    names,
    rows,
    columns(times.task),
  )}  ${times.task.turns} agent turn${times.task.turns === 1 ? "" : "s"}, ${times.task.checks} check run${times.task.checks === 1 ? "" : "s"}\n${notes(times)}${checkLines(times)}${commandLines(times.commands)}`;
}
