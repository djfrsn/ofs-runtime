/**
 * One trial of a benchmark run, from the files it keeps (docs/measure.md, "What a trial keeps").
 * It is named by its cell, since one that never started has no files and no number:
 *
 *   GET /api/bench-trial?run=&configuration=&task=&trial=   its result, its checks, the files it
 *                                     changed and the turns of its agent, without the long texts
 *   GET /api/bench-trial/text?…&part=exam|prompt|earlier|reply&turn=&from=   one text, a piece at a time
 *   GET /api/bench-trial/calls?…&turn=&from=                the tool calls of a turn
 *   GET /api/bench-trial/file-change?…&repository=&path=&from=   the lines of one file it changed
 *
 * What names a file or a turn is only compared with what the trial kept. The grade of its judge is in
 * none of them: that judge is not validated.
 */
import { join } from "node:path";
import {
  cellKey,
  hasEnded,
  type BenchAttempt,
  type BenchRunState,
} from "../../../measure/bench-run.js";
import {
  benchRunDir,
  isBenchRunId,
  trialFolder,
} from "../../../measure/paths.js";
import type { BenchCell } from "../../../exec/events/benchmark.js";
import { parseDiff } from "../../../improve/diff.js";
import { benchFolder, findBenchRun } from "../../../runtime/bench-read.js";
import { LookupError } from "../../../runtime/records.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type { UiContext } from "../context.js";
import { HttpError, intParam } from "../http.js";
import type { Route } from "../routes.js";
import {
  conversationIn,
  examIn,
  type KeptCall,
  type KeptRecord,
  type KeptTurn,
  patchesIn,
  recordIn,
  recordsIn,
} from "../trial-files.js";
import { factoryDirs, withoutFolders } from "./bench-runs.js";
import { addEarlier, whyNever } from "./bench-trial-run.js";
import type {
  BenchTrialResponse,
  TrialCallsResponse,
  TrialCallView,
  TrialFileView,
  TrialKeptView,
  TrialTextResponse,
  TrialTurnView,
} from "./bench-trial-types.js";
import { MOST_LINES, placeOf } from "./file-change.js";
import type { TrialFileChangeResponse } from "./file-change-types.js";
import { setIf } from "./lenient-fields.js";

const MOST_FILES = 500;
/** The characters of one piece of a text, and the calls of one piece of a list. */
const MOST_TEXT = 20_000;
const MOST_CALLS = 200;
const FIRST_WORDS = 300;

/** A trial that was found: whose it is, how the run's log has it, and the folder of its files. */
interface Found {
  entry: RegisteredFactory;
  runId: string;
  cell: BenchCell;
  /** Absent for a run of a version that queued none. */
  queued?: { run: BenchRunState; attempt?: BenchAttempt };
  /** Absent when no attempt of it was made. */
  folder?: string;
  record?: KeptRecord;
}

/** The files of an earlier version's trial are where its report says, when that is a trial's folder. */
const FOLDER = /^trials\/trial-\d+$/;

function inReport(
  ctx: UiContext,
  runId: string,
  cell: BenchCell,
): Found | undefined {
  for (const { entry, bench } of factoryDirs(ctx)) {
    const dir = benchRunDir(bench, runId);
    const records = recordsIn(dir);
    if (records === undefined) continue;
    const record = records.find(
      ({ configuration, task, trial }) =>
        configuration === cell.configuration &&
        task === cell.task &&
        trial === cell.trial,
    );
    if (record === undefined) return undefined;
    const { folder } = record.files;
    const found: Found = { entry, runId, cell, record };
    if (folder !== undefined && FOLDER.test(folder))
      found.folder = join(dir, folder);
    return found;
  }
  return undefined;
}

function inLog(
  ctx: UiContext,
  runId: string,
  cell: BenchCell,
): Found | undefined {
  let detail: ReturnType<typeof findBenchRun>;
  try {
    detail = findBenchRun(ctx.home.registered(), ctx.home.env, runId);
  } catch (error) {
    if (error instanceof LookupError) return undefined;
    throw error;
  }
  const { entry, run } = detail;
  const state = run.trials.find((one) => cellKey(one) === cellKey(cell));
  if (state === undefined) return undefined;
  const { attempt } = state;
  if (attempt === undefined) return { entry, runId, cell, queued: { run } };
  const folder = join(
    benchRunDir(benchFolder(entry, ctx.home.env), runId),
    trialFolder(attempt.index),
  );
  const found: Found = {
    entry,
    runId,
    cell,
    queued: { run, attempt },
    folder,
  };
  setIf(found, "record", recordIn(folder));
  return found;
}

function trialAt(ctx: UiContext, url: URL): Found {
  const runId = url.searchParams.get("run") ?? "";
  if (!isBenchRunId(runId))
    throw new HttpError(400, "name a benchmark run: ?run=<run-id>");
  const cell: BenchCell = {
    configuration: url.searchParams.get("configuration") ?? "",
    task: url.searchParams.get("task") ?? "",
    trial: intParam(url, "trial", 1),
  };
  const found = inLog(ctx, runId, cell) ?? inReport(ctx, runId, cell);
  if (found === undefined)
    throw new HttpError(404, "no such trial of a benchmark run");
  return found;
}

function stateOf({ queued, record }: Found): BenchTrialResponse["state"] {
  if (queued === undefined)
    return record?.outcome === "not-run" ? "never" : "ended";
  const { run, attempt } = queued;
  // One that is being cancelled starts no trial any more.
  const over = hasEnded(run) || run.status === "cancelling";
  if (attempt === undefined) return over ? "never" : "waiting";
  if (attempt.ended === undefined) return "running";
  return attempt.ended.cut === true && !over ? "waiting" : "ended";
}

/** What a reader of the result has to know beside it, as the report's notes say it. */
const notesOf = ({ exam, setup, ownPages, errors }: KeptRecord): string[] => [
  ...(exam.touched.length === 0
    ? []
    : [
        `The change touched files of the exam, whose own version counted: ${exam.touched.join(", ")}.`,
      ]),
  ...setup.passedOver.map(
    ({ step = "" }) => `Setup step ${step} failed and was passed over.`,
  ),
  ...(ownPages.length === 0
    ? []
    : [`The agent opened the repository's own pages: ${ownPages.join(", ")}.`]),
  ...errors,
];

/** How the log says that the trial ended. */
function endOf(
  answer: BenchTrialResponse,
  ended: BenchAttempt["ended"],
  told: (text: string) => string,
): void {
  if (ended === undefined) return;
  answer.ran = ended.ran;
  answer.outcome = ended.outcome;
  if (ended.reason !== undefined) answer.reason = told(ended.reason);
  if (ended.timedOut === true) answer.outOfTime = true;
  setIf(answer, "durationMs", ended.durationMs);
  setIf(answer, "costUsd", ended.costUsd);
}

/** What the record says, over what the log says: the end of a run may change a record. */
function recordOf(
  answer: BenchTrialResponse,
  record: KeptRecord,
  told: (text: string) => string,
): void {
  answer.ran = record.ran;
  setIf(answer, "outcome", record.outcome);
  if (record.reason !== undefined) answer.reason = told(record.reason);
  if (record.timedOut) answer.outOfTime = true;
  setIf(answer, "durationMs", record.durationMs ?? undefined);
  setIf(answer, "costUsd", record.usage.costUsd ?? undefined);
  answer.models = [
    ...new Set(
      record.models.flatMap(({ asked, answered }) => answered ?? asked ?? []),
    ),
  ];
  answer.checks = record.checks.map((check) => ({
    name: check.name ?? "",
    passed: check.passed,
    timedOut: check.timedOut,
    exitCode: check.exitCode,
    durationMs: check.durationMs,
    tail: told(check.outputTail ?? "").trimEnd(),
  }));
  answer.notes = notesOf(record).map(told);
}

const turnView =
  (told: (text: string) => string) =>
  (turn: KeptTurn, at: number): TrialTurnView => {
    const view: TrialTurnView = {
      n: at + 1,
      kind: turn.kind ?? "",
      calls: turn.toolCalls.length,
    };
    setIf(view, "stage", turn.stage);
    setIf(view, "worker", turn.worker);
    setIf(view, "harness", turn.harness);
    setIf(view, "model", turn.answeredBy ?? turn.model);
    setIf(view, "startedAt", turn.startedAt);
    setIf(view, "endedAt", turn.endedAt);
    setIf(view, "stopReason", turn.stopReason);
    setIf(view, "costUsd", turn.usage.costUsd ?? undefined);
    if (turn.error !== undefined) view.error = told(turn.error);
    if (turn.prompt) view.prompt = told(turn.prompt).length;
    if (turn.replayContext) view.earlier = told(turn.replayContext).length;
    if (turn.reply) {
      const reply = told(turn.reply);
      view.reply = reply.length;
      view.said = pieceOf(reply.trim(), 0, FIRST_WORDS).text;
    }
    return view;
  };

/** Every file of the patches with its counts, and the patches that cannot be read. */
function changeIn(
  folder: string,
): Pick<TrialKeptView, "files" | "moreFiles" | "unread"> {
  const files: TrialFileView[] = [];
  const unread: TrialKeptView["unread"] = [];
  for (const { repository, text, why } of patchesIn(folder)) {
    if (text === undefined) {
      unread.push({ repository, why: why ?? "" });
      continue;
    }
    for (const file of parseDiff(text, 0).files) {
      const { name: path, from, change, added, removed, binary } = file;
      const view = { repository, path, change, added, removed, binary };
      files.push(from === undefined ? view : { ...view, from });
    }
  }
  return {
    files: files.slice(0, MOST_FILES),
    moreFiles: Math.max(0, files.length - MOST_FILES),
    unread,
  };
}

function keptOf(
  { folder, record }: Found,
  told: (text: string) => string,
): TrialKeptView | undefined {
  if (folder === undefined || record === undefined) return undefined;
  const talk = conversationIn(folder);
  const exam = examIn(folder);
  // The record alone is no work of an agent to show.
  if (talk === undefined && exam === undefined) return undefined;
  const kept: TrialKeptView = {
    ...changeIn(folder),
    turns: (talk?.turns ?? []).map(turnView(told)),
  };
  if (talk === undefined) kept.noTurn = "The conversation was not kept.";
  else if (talk.turns.length === 0 && talk.notRun !== undefined)
    kept.noTurn = told(talk.notRun);
  if (exam !== undefined) kept.exam = told(exam).length;
  return kept;
}

function benchTrial(ctx: UiContext, url: URL): BenchTrialResponse {
  const found = trialAt(ctx, url);
  const { entry, runId, cell, queued } = found;
  const told = (text: string) => withoutFolders(ctx, entry, text);
  const attempts = (queued?.run.attempts ?? []).filter(
    (one) => cellKey(one) === cellKey(cell),
  );
  const { attempt } = queued ?? {};
  const earlier = attempts.filter((one) => one !== attempt);
  const answer: BenchTrialResponse = {
    factory: { id: entry.id, name: entry.name },
    runId,
    ...cell,
    state: stateOf(found),
    ran: false,
    cut: earlier.length,
    models: [],
    checks: [],
    notes: [],
  };
  setIf(answer, "startedAt", attempt?.startedAt);
  setIf(answer, "endedAt", attempt?.ended?.at);
  const costs = [found.record, ...attempts.map(({ ended }) => ended)];
  if (costs.some((one) => one?.costUnknown === true)) answer.costUnknown = true;
  if (answer.state === "running") return answer;
  const never = whyNever(answer.state, queued?.run);
  if (never !== undefined) answer.reason = told(never);
  endOf(answer, attempt?.ended, told);
  if (found.record !== undefined) recordOf(answer, found.record, told);
  addEarlier(answer, earlier);
  setIf(answer, "kept", keptOf(found, told));
  return answer;
}

/** One piece of a text; a character of two units is not cut in half. */
function pieceOf(text: string, from: number, most: number): TrialTextResponse {
  let to = Math.min(text.length, from + most);
  if (to < text.length && /[\uD800-\uDBFF]/.test(text.charAt(to - 1))) to += 1;
  const piece: TrialTextResponse = { text: text.slice(from, to) };
  if (to < text.length) piece.rest = { characters: text.length - to, from: to };
  return piece;
}

function turnAt({ folder }: Found, url: URL): KeptTurn {
  const turns = folder === undefined ? [] : conversationIn(folder)?.turns;
  const turn = turns?.[intParam(url, "turn", 0) - 1];
  if (turn === undefined)
    throw new HttpError(404, "the trial has no such turn");
  return turn;
}

function trialText(ctx: UiContext, url: URL): TrialTextResponse {
  const found = trialAt(ctx, url);
  const textOf = (): string | undefined => {
    switch (url.searchParams.get("part")) {
      case "exam":
        return found.folder === undefined ? undefined : examIn(found.folder);
      case "prompt":
        return turnAt(found, url).prompt;
      case "earlier":
        return turnAt(found, url).replayContext;
      case "reply":
        return turnAt(found, url).reply;
      default:
        throw new HttpError(
          400,
          "name a text: ?part=exam, prompt, earlier or reply",
        );
    }
  };
  const text = textOf();
  if (text === undefined)
    throw new HttpError(404, "the trial kept no such text");
  return pieceOf(
    withoutFolders(ctx, found.entry, text),
    intParam(url, "from", 0),
    MOST_TEXT,
  );
}

const callView =
  (told: (text: string) => string, from: number) =>
  (call: KeptCall, at: number): TrialCallView => {
    const view: TrialCallView = {
      n: from + at + 1,
      kind: call.kind ?? "other",
      title: told(call.title ?? ""),
    };
    if (call.command !== undefined) view.command = told(call.command);
    if (call.permissionReason !== undefined)
      view.reason = told(call.permissionReason);
    setIf(view, "decision", call.permission);
    setIf(view, "status", call.status);
    setIf(view, "at", call.startedAt);
    setIf(view, "endedAt", call.endedAt);
    return view;
  };

function trialCalls(ctx: UiContext, url: URL): TrialCallsResponse {
  const found = trialAt(ctx, url);
  const { toolCalls } = turnAt(found, url);
  const from = intParam(url, "from", 0);
  const told = (text: string) => withoutFolders(ctx, found.entry, text);
  const answer: TrialCallsResponse = {
    calls: toolCalls.slice(from, from + MOST_CALLS).map(callView(told, from)),
  };
  const left = toolCalls.length - from - MOST_CALLS;
  if (left > 0) answer.rest = { calls: left, from: from + MOST_CALLS };
  return answer;
}

function fileChange(ctx: UiContext, url: URL): TrialFileChangeResponse {
  const { folder } = trialAt(ctx, url);
  const repository = url.searchParams.get("repository") ?? "";
  const path = url.searchParams.get("path") ?? "";
  const patch = (folder === undefined ? [] : patchesIn(folder)).find(
    (one) => one.repository === repository,
  );
  const missing = new HttpError(404, "the trial changed no such file");
  if (patch === undefined) throw missing;
  if (patch.text === undefined) return { state: "gone", why: patch.why ?? "" };
  const skip = intParam(url, "from", 0);
  const { files, left } = parseDiff(patch.text, MOST_LINES, {
    skip,
    only: path,
  });
  const own = files.filter(({ name }) => name === path);
  const [first] = own;
  if (first === undefined) throw missing;
  if (first.binary)
    return { state: "gone", why: "A binary file: it has no lines to show." };
  const { from, change } = first;
  const sum = (of: "added" | "removed") =>
    own.reduce((total, file) => total + file[of], 0);
  const answer: TrialFileChangeResponse = {
    state: "lines",
    repository,
    path,
    ...(from !== undefined && { from }),
    change,
    added: sum("added"),
    removed: sum("removed"),
    places: own.flatMap(({ hunks }) => hunks.map(placeOf)),
  };
  if (left.lines > 0)
    answer.rest = {
      lines: left.lines,
      places: left.hunks,
      from: skip + MOST_LINES,
    };
  return answer;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/bench-trial$/,
    handle: ({ ctx, url }) => benchTrial(ctx, url),
  },
  {
    pattern: /^\/api\/bench-trial\/text$/,
    handle: ({ ctx, url }) => trialText(ctx, url),
  },
  {
    pattern: /^\/api\/bench-trial\/calls$/,
    handle: ({ ctx, url }) => trialCalls(ctx, url),
  },
  {
    pattern: /^\/api\/bench-trial\/file-change$/,
    handle: ({ ctx, url }) => fileChange(ctx, url),
  },
];
