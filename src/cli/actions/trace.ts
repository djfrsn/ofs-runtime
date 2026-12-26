/** The work of `ofs trace`; `src/cli/commands/trace.ts` declares the command. */
import { readTrace } from "../../runtime/trace.js";
import { OWNERS } from "../../telemetry/owners.js";
import type { Trace, TraceSpan } from "../../telemetry/trace.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";
import { durationText, printable } from "./show-times.js";

export interface TraceFlags {
  json?: boolean;
  /** The memory of the runtime's own processes, in place of a task. */
  memory?: boolean;
  /** With `memory`: a moment, or a time from one to another. */
  at?: string;
}

/** How many of the things inside another the text lists; `--json` has them all. */
export const LISTED = 5;

/** The words after a span's name: which stage, turn or check it is of. */
export function factsText({
  facts = {},
}: {
  facts?: TraceSpan["facts"] | undefined;
}): string {
  return Object.entries(facts)
    .map(([fact, value]) => {
      if (fact === "visit") return `#${value}`;
      return fact === "attempt" ? `attempt ${value}` : printable(String(value));
    })
    .map((word) => ` ${word}`)
    .join("");
}

export function sizeText({
  size = {},
}: {
  size?: TraceSpan["size"] | undefined;
}): string {
  const { rows, bytes, files } = size;
  return [
    rows === undefined ? "" : `, ${rows} rows`,
    bytes === undefined ? "" : `, ${bytes} bytes`,
    files === undefined ? "" : `, ${files} file${files === 1 ? "" : "s"}`,
  ].join("");
}

export const HOW = {
  ok: "",
  failed: ", failed",
  cancelled: ", stopped",
  interrupted: ", interrupted",
} as const;

/** The spans of a trace, by what they ran inside. */
class Tree {
  private readonly inside = new Map<string | undefined, TraceSpan[]>();
  private readonly now: number;
  private readonly bare: ReadonlySet<string>;

  constructor(trace: Trace, now: number) {
    for (const span of trace.spans) {
      const beside = this.inside.get(span.parent) ?? [];
      beside.push(span);
      this.inside.set(span.parent, beside);
    }
    this.now = now;
    this.bare = new Set(trace.withoutDetail);
  }

  private took(span: TraceSpan): number {
    return span.durationMs ?? Math.max(0, this.now - span.startedAt);
  }

  private line(span: TraceSpan, depth: number): string {
    const open = span.name === "gate" ? ", open" : ", running";
    const how = span.durationMs === undefined ? open : HOW[span.end ?? "ok"];
    const bare = this.bare.has(span.id) ? ", runtime detail not recorded" : "";
    return `${"  ".repeat(depth)}${span.name}${factsText(span)}: ${durationText(this.took(span))}${sizeText(span)}${how}${bare}\n`;
  }

  /** The stages in order, and in each what took the most time first. */
  text(): string {
    const stages = this.inside.get(undefined) ?? [];
    return stages
      .map((stage) => this.line(stage, 1) + this.within(stage, 2))
      .join("");
  }

  /**
   * Whether it, or something inside it, still runs or was cut: what a reader of a stuck task looks
   * for, however short the step around it.
   */
  private isOpenOrCut(span: TraceSpan): boolean {
    if (span.durationMs === undefined || span.end === "interrupted")
      return true;
    const inside = this.inside.get(span.id) ?? [];
    return inside.some((one) => this.isOpenOrCut(one));
  }

  private within(span: TraceSpan, depth: number): string {
    const all = (this.inside.get(span.id) ?? []).toSorted(
      (a, b) => this.took(b) - this.took(a),
    );
    const shown = all.filter(
      (one, index) => index < LISTED || this.isOpenOrCut(one),
    );
    const left = all.length - shown.length;
    const more =
      left > 0 ? `${"  ".repeat(depth)}(${left} shorter: --json)\n` : "";
    return (
      shown
        .map((one) => this.line(one, depth) + this.within(one, depth + 1))
        .join("") + more
    );
  }
}

function notes(trace: Trace): string {
  const lines: string[] = [];
  if (trace.unreadable === true)
    lines.push(
      "the recorded operations cannot be read (telemetry.db): this is what the event log tells",
    );
  else if (
    // Without it nothing ran yet: there is nothing that could be missing.
    trace.withoutDetail.length > 0 &&
    trace.spans.every(({ layer }) => layer === "factory")
  )
    lines.push(
      "what the runtime did is not recorded for this task: it ran before the runtime recorded that, with it turned off or not possible, or longer ago than the records are kept",
    );
  if (trace.dropped > 0)
    lines.push(
      `${trace.dropped} operations were not recorded for lack of room, of this task or of others that ran beside it`,
    );
  return lines.map((line) => `  ${line}\n`).join("");
}

/** The text of `ofs trace <task>`. */
function renderTrace(trace: Trace, now: number): string {
  const { task, state, wallMs, owners, notRecordedMs } = trace;
  const so = state === "running" ? "not ended, " : `${state}, `;
  const shares = OWNERS.map(
    (owner) => `${owner} ${durationText(owners[owner])}`,
  );
  return `task ${task}: ${so}${durationText(wallMs)}${state === "running" ? " so far" : ""}
  ${[...shares, `not recorded ${durationText(notRecordedMs)}`].join(", ")}
${notes(trace)}${new Tree(trace, now).text()}`;
}

export async function traceAction(
  context: CliContext,
  taskId: string | undefined,
  opts: TraceFlags,
): Promise<void> {
  if (opts.memory === true && taskId === undefined) {
    const { memoryAction } = await import("./trace-memory.js");
    return memoryAction(context, opts);
  }
  if (taskId === undefined || opts.memory === true || opts.at !== undefined) {
    context.io.stderr(
      "error: name a task, or ask for --memory without one; --at goes with --memory (memory is that of a whole process, never of one task)\n",
    );
    context.setExitCode(EXIT.usage);
    return;
  }
  return withRuntime(context, async (runtime) => {
    const id = await taskIdOf(runtime, taskId, runtime);
    const trace = readTrace(runtime, id);
    if (opts.json === true) json(context.io, trace);
    else context.io.stdout(renderTrace(trace, Date.now()));
    return EXIT.ok;
  });
}
