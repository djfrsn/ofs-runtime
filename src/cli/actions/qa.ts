/** The work of `ofs qa`; `src/cli/commands/qa.ts` declares the command. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { TASK_ID_PATTERN } from "../../exec/ids.js";
import { qaLines, qaText } from "../../exec/qa.js";
import type { QaCheck } from "../../exec/qa.js";
import { runtimeProcessAlive } from "../../runtime/api.js";
import { type InterventionActor, madeBy } from "../../runtime/intervene.js";
import { howToRecord } from "../../runtime/landed-task.js";
import { readQa, recordQa, type RecordedQa } from "../../runtime/qa.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { json, taskName, withRuntime } from "../shared.js";
import { factoryHere } from "../task-ref.js";

/** The options that say something of the one finding `--found` names. */
const OF_FINDING = [
  "severity",
  "category",
  "shown",
  "review",
  "cause",
  "before",
] as const;
/** The options that say something of the check. */
const OF_CHECK = ["commit", "note", "run"] as const;

type Said = Partial<
  Record<(typeof OF_FINDING)[number] | (typeof OF_CHECK)[number], string>
>;

export interface QaFlags extends Said {
  found?: string;
  replaces?: string;
  /** A JSON file with the event's own fields, in place of the options above. */
  from?: string;
  /** Queue one task for what was found. */
  fix?: boolean;
  /** `--as <delegate>`: record it as a delegate this machine declares. */
  as?: string;
  json?: boolean;
}

/** The check as somebody wrote it; `recordQa` holds it to its rules. */
type Given = Record<string, z.core.util.JSONType>;

/** The options of the command that say what was found, by the names a person typed. */
const saying = (flags: QaFlags): string[] =>
  (["found", "replaces", ...OF_FINDING, ...OF_CHECK] as const).filter(
    (name) => flags[name] !== undefined,
  );

/** Those of the options `names` that were given, by their names. */
const saidOf = (flags: QaFlags, names: readonly (keyof Said)[]) =>
  Object.fromEntries(
    names.flatMap((name) => {
      const said = flags[name];
      return said === undefined ? [] : [[name, said] as const];
    }),
  );

/** The check the options describe. */
function fromFlags(result: string | undefined, flags: QaFlags) {
  const finding = {
    ...(flags.found !== undefined && { what: flags.found }),
    ...saidOf(flags, OF_FINDING),
  };
  return {
    ...(result !== undefined && { result }),
    ...saidOf(flags, OF_CHECK),
    ...(flags.replaces !== undefined && { replaces: Number(flags.replaces) }),
    ...(Object.keys(finding).length > 0 && { findings: [finding] }),
  };
}

/** The check a file describes, or the problem that stops the command. */
function fromFile(
  path: string,
  file: string,
  result: string | undefined,
): { given: Given } | { problem: string } {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return { problem: `--from ${file}: no such file, or it cannot be read` };
  }
  let read: ReturnType<typeof FileFields.safeParse>;
  try {
    read = FileFields.safeParse(JSON.parse(text));
  } catch {
    return { problem: `--from ${file} is not JSON` };
  }
  if (!read.success)
    return { problem: `--from ${file} does not hold one JSON object` };
  const given = read.data;
  if (result === undefined) return { given };
  const said = given["result"] ?? result;
  return said === result
    ? { given: { ...given, result } }
    : {
        problem: `--from ${file} says ${JSON.stringify(said)}, and the command ${result}: say one of them`,
      };
}

const FileFields = z.record(z.string(), z.json());

function givenOf(
  runtime: Runtime,
  result: string | undefined,
  flags: QaFlags,
): { given: Given } | { problem: string } {
  if (flags.from === undefined) return { given: fromFlags(result, flags) };
  const beside = saying(flags);
  if (beside.length > 0)
    return {
      problem: `--from holds the whole check: it does not go with ${beside.map((name) => `--${name}`).join(", ")}`,
    };
  return fromFile(resolve(runtime.cwd, flags.from), flags.from, result);
}

/** Whether a runner is on to take the task; without one, how to start one. */
const runnerLines = (runtime: Runtime, taskId: string): string[] =>
  runtimeProcessAlive(runtime)
    ? []
    : [
        `  no runner is running; start one with: ofs start (or run it here with: ofs resume ${taskId})`,
      ];

/** Whether a task can still be started for what the check found. */
const mayFix = ({ result, fix }: QaCheck): boolean =>
  result === "returned" && fix === undefined;

/** The new task, or how to start one; nothing for a check that needs none. */
function fixLines(
  runtime: Runtime,
  { task, check, landed, fix }: RecordedQa,
): string[] {
  if (fix !== undefined)
    return [
      `  queued ${taskName(fix.id, fix.ticket, fix.name)} for it`,
      ...runnerLines(runtime, fix.id),
    ];
  if (!mayFix(check)) return [];
  if (!landed)
    return [
      `  no task can be started for it yet, since the log records no landing; ${howToRecord(task.id)}`,
    ];
  // Both ways are said: which one the factory takes is in its files, and recording reads none.
  return [
    `  start a task for it with: ofs qa ${task.id} --replaces ${check.cycle} --fix`,
    `  or, in a factory that requires acceptance criteria, with: ofs run "<request>" --factory ${task.factory.name} --criteria <file> --caused-by ${task.id}`,
  ];
}

function printRecorded(
  io: CliIO,
  runtime: Runtime,
  recorded: RecordedQa,
): void {
  const { task, check } = recorded;
  const lines = [
    `recorded for ${taskName(task.id, task.ticket, task.name)} in ${task.factory.name}: ${qaText(check)}`,
    ...fixLines(runtime, recorded),
    `  the task is unchanged (${task.status}); see its checks with: ofs qa ${task.id}`,
  ];
  io.stdout(`${lines.join("\n")}\n`);
}

function printChecks(
  io: CliIO,
  runtime: Runtime,
  { task, checks, landed }: ReturnType<typeof readQa>,
  asJson: boolean,
): void {
  if (asJson) {
    json(io, { task: task.id, checks });
    return;
  }
  const name = taskName(task.id, task.ticket, task.name);
  io.stdout(
    checks.length === 0
      ? `${name}: no check after the merge is recorded\n`
      : `${name}, checked after the merge:\n${checks
          .flatMap((check) => [
            ...qaLines(check),
            ...fixLines(runtime, { task, check, landed }),
          ])
          .map((line) => `  ${line}\n`)
          .join("")}`,
  );
}

/** The factory a name that is no task id is looked for in: the one of the current directory. */
const factoryFor = (runtime: Runtime, named: string) =>
  TASK_ID_PATTERN.test(named) ? undefined : factoryHere(runtime, named);

/** `ofs qa check <task>`: queues the task of an agent that checks the merged change. */
export function qaCheckAction(
  context: CliContext,
  named: string,
  flags: Pick<QaFlags, "commit" | "as" | "json">,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const { startCheck } = await import("../../runtime/qa-check.js");
    const actor: InterventionActor = {
      interactive: context.options.interactive ?? process.stdin.isTTY === true,
    };
    if (flags.as !== undefined) actor.delegate = flags.as;
    const started = await startCheck(runtime, named, {
      who: madeBy(runtime, actor, "start a check"),
      within: await factoryFor(runtime, named),
      commit: flags.commit,
    });
    const { task, checks, commit, before, round } = started;
    if (flags.json === true) {
      json(io, { task: task.id, checks: checks.id, commit, before, round });
      return EXIT.ok;
    }
    const lines = [
      `queued ${taskName(task.id, task.ticket, task.name)} in ${task.factory.name}: it checks ${taskName(checks.id, checks.ticket, checks.name)} at commit ${commit.slice(0, 12)}`,
      ...(round === undefined
        ? []
        : [
            `  round ${round} landed it, and the log records no landing since; to check another: --commit <sha>`,
          ]),
      ...runnerLines(runtime, task.id),
      `  the checked task is unchanged (${checks.status}); what is found is listed by: ofs qa ${checks.id}`,
    ];
    io.stdout(`${lines.join("\n")}\n`);
    return EXIT.ok;
  });
}

export function qaAction(
  context: CliContext,
  taskId: string,
  result: string | undefined,
  flags: QaFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    // An id, a ticket key, a commit or a number, of the factory the current directory chooses.
    const within = await factoryFor(runtime, taskId);
    const lists =
      result === undefined &&
      flags.from === undefined &&
      flags.fix !== true &&
      flags.as === undefined &&
      saying(flags).length === 0;
    if (lists) {
      const read = readQa(runtime, taskId, within);
      printChecks(io, runtime, read, flags.json === true);
      return EXIT.ok;
    }
    const read = givenOf(runtime, result, flags);
    if ("problem" in read) {
      io.stderr(`error: ${read.problem}\n`);
      return EXIT.usage;
    }
    const actor: InterventionActor & Parameters<typeof recordQa>[3] = {
      interactive: context.options.interactive ?? process.stdin.isTTY === true,
      fix: flags.fix === true,
    };
    if (flags.as !== undefined) actor.delegate = flags.as;
    if (within !== undefined) actor.within = within;
    const recorded = await recordQa(runtime, taskId, read.given, actor);
    const { task, check, fix } = recorded;
    if (flags.json !== true) printRecorded(io, runtime, recorded);
    else
      json(
        io,
        fix === undefined
          ? { task: task.id, check }
          : { task: task.id, check, fix },
      );
    return EXIT.ok;
  });
}
