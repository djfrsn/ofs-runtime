/** The work of `ofs answer`; `src/cli/commands/answer.ts` declares the command. */
import type { Actor } from "../../exec/actor.js";
import { answererText } from "../../exec/answerer.js";
import {
  criteriaChangeLines,
  type CriterionEdit,
} from "../../exec/criteria.js";
import { runsToText } from "../../exec/run-to.js";
import { delegateActor } from "../../runtime/actor.js";
import { runtimeProcessAlive } from "../../runtime/api.js";
import { answerGateAsDelegate } from "../../runtime/delegate.js";
import { answerGate } from "../../runtime/human.js";
import type { GateSummary } from "../../runtime/records.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext, CliIO } from "../context.js";
import { readCriteria } from "../criteria-file.js";
import { EXIT } from "../exit.js";
import { continueHere } from "../continue.js";
import { humanTerminal } from "../human-terminal.js";
import { json, taskName, withRuntime, type NamedTask } from "../shared.js";

/** The choice, the text and the new criteria of an answer, as `answerGate` takes them. */
type GateAnswer = Parameters<typeof answerGate>[2];

/**
 * After a human action (answer, retry): continue the task here unless `--no-run`, or unless a
 * runtime process is alive (it picks the task up). Returns the exit code.
 */
export async function continueAfter(
  runtime: Runtime,
  io: CliIO,
  /** The task: its id, and its ticket key when it carries one, as every line names it (403). */
  task: NamedTask,
  /** `actor`: who acted, when it is not who runs this command (`ofs answer --as`). */
  how: { run: boolean; json: boolean; actor?: Actor | undefined },
): Promise<number> {
  const named = taskName(task.id, task.ticket);
  if (!how.run) {
    if (!how.json)
      io.stdout(
        `${named} continues on its next run (ofs resume ${task.id}, or a runner)\n`,
      );
    return EXIT.ok;
  }
  if (runtimeProcessAlive(runtime)) {
    if (!how.json) io.stdout(`the runner picks ${named} up\n`);
    return EXIT.ok;
  }
  return continueHere(runtime, io, task.id, how.json, how.actor);
}

/** Options of `ofs answer`. */
export interface AnswerOptions {
  text?: string;
  /** A text file with the criteria that replace the task's, with a choice that sends it back to work. */
  criteria?: string;
  /** Texts of criteria to add to the task's, with such a choice. */
  addCriterion?: string[];
  /** Ids of criteria to remove from the task's. */
  removeCriterion?: string[];
  /** `<id>=<text>`: criteria of the task's to give a new text. */
  changeCriterion?: string[];
  /** How far the task runs from this answer on: `next`, a checkpoint or `pull-request`. */
  to?: string;
  run: boolean;
  json?: boolean;
  /** `--as <delegate>`: answer as a delegate this machine declares, not as a person. */
  as?: string;
}

/**
 * Records the answer: as a person through the human channel, or as the delegate `--as` names,
 * which does not go through that channel at all (`src/runtime/delegate.ts`, docs/cli.md).
 */
function recordAnswer(
  context: CliContext,
  runtime: Runtime,
  gateId: string,
  answer: GateAnswer,
  opts: AnswerOptions,
): GateSummary {
  const interactive =
    context.options.interactive ?? process.stdin.isTTY === true;
  if (opts.as === undefined) {
    const terminal = humanTerminal(context, runtime, "answer a gate");
    return answerGate(runtime, gateId, answer, terminal);
  }
  return answerGateAsDelegate(runtime, gateId, answer, {
    delegate: opts.as,
    interactive,
  });
}

/**
 * The single changes the flags ask for: removals, then new texts, then additions. Or the flag
 * that cannot be read.
 */
function criteriaEdits(
  opts: AnswerOptions,
): { edits: CriterionEdit[] } | { problem: string; edits?: undefined } {
  const edits: CriterionEdit[] = (opts.removeCriterion ?? []).map((id) => ({
    op: "remove",
    id: id.trim(),
  }));
  for (const change of opts.changeCriterion ?? []) {
    const at = change.indexOf("=");
    if (at < 1)
      return {
        problem: `--change-criterion ${JSON.stringify(change)} is not <id>=<text>, as in AC2="Given a name, then the greeting is short."`,
      };
    edits.push({
      op: "change",
      id: change.slice(0, at).trim(),
      text: change.slice(at + 1),
    });
  }
  for (const text of opts.addCriterion ?? []) edits.push({ op: "add", text });
  return { edits };
}

/**
 * Puts what the flags say of the criteria onto the answer: a whole list from `--criteria`, or
 * single changes. Returns the problem that stops the command, as a usage error.
 */
function readCriteriaFlags(
  runtime: Runtime,
  io: CliIO,
  opts: AnswerOptions,
  answer: GateAnswer,
): string | undefined {
  const flags = criteriaEdits(opts);
  if (flags.edits === undefined) return flags.problem;
  const { edits } = flags;
  if (opts.criteria !== undefined) {
    if (edits.length > 0)
      return "--criteria gives the whole list: it does not go with --add-criterion, --remove-criterion or --change-criterion";
    const read = readCriteria(runtime.cwd, opts.criteria);
    if (read.criteria === undefined) return `--criteria ${read.problem}`;
    answer.criteria = read.criteria;
  } else if (edits.length > 0) answer.criteriaEdits = edits;
  else return undefined;
  // Said before the answer is recorded, so that what it does to the list is read first.
  if (opts.json !== true)
    answer.onCriteria = (after) => {
      const lines = criteriaChangeLines(after).map((line) => `  ${line}\n`);
      io.stdout(`acceptance criteria from this answer on:\n${lines.join("")}`);
    };
  return undefined;
}

export function answerAction(
  context: CliContext,
  gateId: string,
  choice: string | undefined,
  opts: AnswerOptions,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const answer: GateAnswer = {};
    if (choice !== undefined) answer.choice = choice;
    if (opts.text !== undefined) answer.text = opts.text;
    if (opts.to !== undefined) answer.to = opts.to;
    const problem = readCriteriaFlags(runtime, io, opts, answer);
    if (problem !== undefined) {
      io.stderr(`error: ${problem}\n`);
      return EXIT.usage;
    }
    const gate = recordAnswer(context, runtime, gateId, answer, opts);
    if (opts.json && !opts.run) {
      json(io, { gate });
      return EXIT.ok;
    }
    if (!opts.json)
      io.stdout(
        `answered gate ${gate.gate} (${gate.id}) of ${taskName(gate.taskId, gate.ticket)} in ${gate.factory.name}${gate.delegate === undefined ? "" : ` as ${answererText(gate.answeredBy ?? "", gate.delegate)}`}${runsToText(opts.to)}\n`,
      );
    const actor = opts.as === undefined ? undefined : delegateActor(opts.as);
    return continueAfter(
      runtime,
      io,
      { id: gate.taskId, ticket: gate.ticket },
      { run: opts.run, json: opts.json === true, actor },
    );
  });
}
