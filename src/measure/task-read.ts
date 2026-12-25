import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { PayloadMap } from "../exec/events.js";
import { shortId } from "../exec/ids.js";
import { LimitedDriver } from "../exec/limited-driver.js";
import { lastResultBlock, resultBlock, type Parsed } from "../exec/protocol.js";
import { reportedContext } from "../exec/turn-cost.js";
import type { AgentDriver, TurnResult } from "../model/types.js";
import { clip } from "./evidence.js";
import { noteJudgeSession, noteJudgeTurnStarted } from "./judge.js";
import {
  chooseJudge,
  type ChosenJudge,
  type JudgeCandidate,
} from "./judge-model.js";
import { judgeWorker, MeasureError } from "./scorers.js";
import type { TaskAuthor } from "./task-state-types.js";
import {
  checkFolder,
  note,
  versionOf,
  type CheckContext,
  type TaskToCheck,
} from "./task-check.js";
import { trialRequest } from "./trial-request.js";

/**
 * A model reads a benchmark task's request beside its exam and lists what the exam asks for that
 * the request does not say, and the other way round. It decides nothing: a person does, on its list.
 */

/** Asked again after an answer that cannot be read, at most this often. */
export const READ_AGAIN = 2;
/** The most of one exam file that stands in the prompt; the whole file is in the working folder. */
const FILE_LIMIT = 20_000;

export interface Reader {
  driver: AgentDriver;
  /** The models this machine has set up for its roles. */
  judges: readonly JudgeCandidate[];
}

/** The model that reads the task: the most independent one of who wrote the change. */
export function readerOf(
  { factory }: Pick<CheckContext, "factory">,
  author: TaskAuthor | undefined,
  { judges }: Pick<Reader, "judges">,
): Omit<ChosenJudge, "independence"> {
  // A person's work is as far from one model as from another: the first of the machine's reads it.
  const [first] = judges;
  if (author?.kind !== "model" && first !== undefined) return first;
  const { harness } = factory.workers[factory.foreman] ?? {};
  const doneBy =
    author?.kind === "model"
      ? author
      : { adapter: harness?.type ?? "", model: harness?.model ?? "" };
  return chooseJudge({ named: undefined, candidates: judges, doneBy });
}

const Lists = z.object({
  examAsks: z.array(z.string().trim().min(1)),
  requestAsks: z.array(z.string().trim().min(1)),
});
type Read = z.output<typeof Lists>;

function parseLists(text: string): Parsed<Read> {
  const block = lastResultBlock(text);
  if (!block.ok) return block;
  const lists = Lists.safeParse(block.value);
  return lists.success
    ? { ok: true, value: lists.data }
    : {
        ok: false,
        error:
          'the block needs "examAsks" and "requestAsks", two lists of text',
      };
}

const ANSWER = resultBlock({
  examAsks: ["<what the exam asks for and the request does not say>"],
  requestAsks: ["<what the request asks for and the exam does not check>"],
});

function promptFor({ task, exam }: TaskToCheck): string {
  const others = new Set(task.otherTests);
  const files = exam.flatMap(({ path, data }) => {
    const text = data.includes(0) ? "(a binary file)" : data.toString("utf8");
    return [`#### ${path}`, "```text", clip(text, FILE_LIMIT), "```"];
  });
  return [
    `# Does the request of benchmark task ${task.slug} cover its exam?`,
    "",
    "An agent will be given the request below and nothing else. Tests that it cannot see, the exam, then decide whether its work passes. A good solution of the request must pass, however it is written.",
    "",
    "List each thing the exam asks for that somebody who follows the request could miss or do another way: a name, a message, a format, a default, a behaviour. Leave out what the request says, what its list of names gives and what the existing code settles.",
    "Then list what the request asks for that no test of the exam checks.",
    "Name the test and the words of each. Empty lists are a good answer when nothing is missing. You decide nothing: a person reads the lists.",
    "",
    "## The request, as the agent is given it",
    "",
    "```text",
    trialRequest(task),
    "```",
    "",
    "## The exam",
    "",
    "Its commands:",
    ...task.checks
      .filter(({ name }) => !others.has(name))
      .map(({ name, run }) => `- ${name}: \`${run}\``),
    "",
    "Its files, which are in your working folder too:",
    "",
    ...files,
    "",
    "## Result protocol",
    "End your reply with one fenced block in this form:",
    ANSWER,
  ].join("\n");
}

type Listed = PayloadMap["bench.task.read"];

/** Asks the model and records its lists. Throws when it cannot be asked or gives no readable answer. */
export async function readTask(
  ctx: CheckContext,
  about: TaskToCheck,
  reader: Reader,
): Promise<Listed> {
  const { store } = ctx;
  const { adapter, model, reasoningLevel } = readerOf(
    ctx,
    about.task.origin?.author,
    reader,
  );
  const id = shortId("c");
  const folder = checkFolder(ctx);
  const worker = judgeWorker({
    id: "benchmark-task-reader",
    model,
    harnessType: adapter,
    prompt:
      "You compare a request with the tests that will judge the work done for it. You read and report; you change nothing.",
    ...(reasoningLevel !== undefined && { reasoningLevel }),
  });
  const sessionKey = `${id}:read`;
  const context = { runId: id, worker: worker.id, adapter, model };
  const turn = { taskId: id, sessionKey, context };
  note(ctx, id, "bench.task.check.started", {
    ...versionOf(about),
    check: "request",
  });
  try {
    for (const { path, data } of about.exam) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), data);
    }
    const driver = new LimitedDriver(reader.driver, store);
    let prompt = promptFor(about);
    let problem = "";
    for (let attempt = 1; attempt <= READ_AGAIN + 1; attempt += 1) {
      noteJudgeTurnStarted(store, turn)(attempt);
      const result = await driver.runTurn({
        taskId: id,
        kind: "judge",
        worker,
        sessionKey,
        cwd: folder,
        prompt,
        meta: { attempt },
        onSession: noteJudgeSession(store, turn),
      });
      noteTurn(ctx, turn, { attempt, prompt, result });
      const read = parseLists(result.text);
      if (read.ok) {
        const listed = { ...versionOf(about), ...read.value, adapter, model };
        note(ctx, id, "bench.task.read", listed);
        return listed;
      }
      problem = read.error;
      prompt = `Your answer could not be read: ${problem}. Answer again and end with one block in this form:\n${ANSWER}`;
    }
    throw new MeasureError(
      `${adapter}/${model} gave no readable answer about task ${about.task.slug}: ${problem}`,
    );
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** What the turn said and cost, in the log of the check. */
function noteTurn(
  { store }: CheckContext,
  { taskId, sessionKey, context }: Parameters<typeof noteJudgeTurnStarted>[1],
  turn: { attempt: number; prompt: string; result: TurnResult },
): void {
  const { attempt, prompt, result } = turn;
  const completed: PayloadMap["turn.completed"] = {
    kind: "judge",
    sessionKey,
    attempt,
    prompt: store.putText(prompt),
    reply: store.putText(result.text),
    toolCalls: result.toolCalls.length,
  };
  if (result.usage) completed.usage = result.usage;
  if (result.stopReason !== undefined) completed.stopReason = result.stopReason;
  store.append(
    taskId,
    [{ type: "turn.completed", payload: completed }],
    reportedContext(context, result),
  );
}
