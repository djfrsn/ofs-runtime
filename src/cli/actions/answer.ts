/** The work of `ofs answer`; `src/cli/commands/answer.ts` declares the command. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
import { giveAnswer, type HumanAnswer } from "../../runtime/human.js";
import { locateTask, type GateSummary } from "../../runtime/records.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext, CliIO } from "../context.js";
import { readCriteria } from "../criteria-file.js";
import { EXIT } from "../exit.js";
import { continueHere } from "../continue.js";
import { humanTerminal } from "../human-terminal.js";
import { json, taskName, withRuntime, type NamedTask } from "../shared.js";

/** The choice, the text and the new criteria of an answer, as `giveAnswer` takes them. */
type GateAnswer = HumanAnswer;

/**
 * After a human action (answer, retry): continue the task here unless `--no-run`, or unless a
 * runner is alive (it picks the task up). Returns the exit code.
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
  const { store } = locateTask(runtime, task.id);
  if (!how.json && store.pauses.of(task.id) !== undefined) {
    io.stdout(`${named} is paused; it goes on after: ofs resume ${task.id}\n`);
    return EXIT.ok;
  }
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
  /** `--request <file>`: the request of the task an approved improvement starts. */
  request?: string;
  run: boolean;
  json?: boolean;
  /** `--as <delegate>`: answer as a delegate this machine declares, not as a person. */
  as?: string;
}

/**
 * Records the answer: as a person through the human channel, or as the delegate `--as` names,
 * which does not go through that channel at all (`src/runtime/delegate.ts`, docs/cli.md).
 */
async function recordAnswer(
  context: CliContext,
  runtime: Runtime,
  gateId: string,
  answer: GateAnswer,
  opts: AnswerOptions,
): Promise<{ gate: GateSummary; started?: string }> {
  const interactive =
    context.options.interactive ?? process.stdin.isTTY === true;
  if (opts.as === undefined) {
    const terminal = humanTerminal(context, runtime, "answer a gate");
    return giveAnswer(runtime, gateId, answer, terminal);
  }
  const gate = answerGateAsDelegate(runtime, gateId, answer, {
    delegate: opts.as,
    interactive,
  });
  return { gate };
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

/** Puts the request the file of `--request` holds onto the answer, or says why it cannot. */
function readRequest(
  runtime: Runtime,
  { request, as }: AnswerOptions,
  answer: GateAnswer,
): string | undefined {
  if (request === undefined) return undefined;
  if (as !== undefined)
    return "--request does not go with --as: only a person approves a proposed improvement";
  try {
    answer.request = readFileSync(resolve(runtime.cwd, request), "utf8");
    return undefined;
  } catch {
    return `--request ${request}: no such file, or it cannot be read`;
  }
}

/** Words that name a criterion: `AC4`, `criterion 4`. They remove none; only a flag does. */
const NAMES_CRITERION = /\bAC\d+\b|\bcriteri(?:on|a) #?\d+\b/i;

/**
 * The line for an answer whose text names a criterion and that removed none; empty for any other.
 * Called before the answer is recorded, and what it returns after it.
 */
function noneRemovedLine(answer: GateAnswer): () => string {
  const removed: string[] = [];
  const { onCriteria, text = "" } = answer;
  if (onCriteria !== undefined)
    answer.onCriteria = (after) => {
      for (const op of after.ops) if (op.op === "remove") removed.push(op.id);
      onCriteria(after);
    };
  return () =>
    removed.length === 0 && NAMES_CRITERION.test(text)
      ? "no criterion was removed: an answer removes one with --remove-criterion <id>\n"
      : "";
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
    const problem =
      readRequest(runtime, opts, answer) ??
      readCriteriaFlags(runtime, io, opts, answer);
    if (problem !== undefined) {
      io.stderr(`error: ${problem}\n`);
      return EXIT.usage;
    }
    const noneRemoved = noneRemovedLine(answer);
    const recorded = await recordAnswer(context, runtime, gateId, answer, opts);
    const { gate, started } = recorded;
    if (opts.json && !opts.run) {
      json(io, recorded);
      return EXIT.ok;
    }
    if (!opts.json)
      io.stdout(
        `answered gate ${gate.gate} (${gate.id}) of ${taskName(gate.taskId, gate.ticket)} in ${gate.factory.name}${gate.delegate === undefined ? "" : ` as ${answererText(gate.answeredBy ?? "", gate.delegate)}`}${runsToText(opts.to)}\n${noneRemoved()}`,
      );
    if (!opts.json && started !== undefined)
      io.stdout(
        `started task ${started}, which makes the change (ofs resume ${started} runs it when no runner is on)\n`,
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
