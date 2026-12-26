// Fills the event log of a scratch home (`scratch-home.mjs`) with the past of a factory that ran
// for two months, for the measuring scripts. The events are made up and appended by the build's own
// store: a real run of that many tasks would take hours. They have the shapes of real ones and the
// size this repository's own factory had them in (278 MB in 144 thousand events): most of it is the
// outputs of the stages, which each step saves again. The same call writes the same log but for its
// ids and times.
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const built = (path) => import(pathToFileURL(join(dist, path)).href);

/** Visits of one task: a plan, and then twelve rounds of `implement` and `review`. */
const VISITS = 25;
const attempt = 1;
const DAYS = 60;
const DAY_MS = 86_400_000;
/** So many of the last tasks wait at a gate, for the pages that list those. */
const WAITING = 5;

const WORDS =
  "the change reads each page of log and keeps what a test needs before it goes on to next step".split(
    " ",
  );

/** A text of `length` characters that differs with `seed`. */
function textOf(seed, length) {
  let text = `${seed}:`;
  for (let at = seed; text.length < length; at += 7)
    text += ` ${WORDS[at % WORDS.length]}${at % 97}`;
  return text.slice(0, length);
}

/** The events of one visit of a stage, in the order the executor writes them. */
function visitEvents({ store, taskId, seed, visit, stage, next, step }) {
  const text = (of, length) => store.putText(textOf(seed + of, length));
  const outputs = {
    result: stage === "review" && next !== "end" ? "changes" : "approved",
    summary: textOf(seed + 1, 2100),
    files: [`src/part-${seed % 40}.ts`],
  };
  const sessionKey = `${taskId}/${stage}`;
  const allowed = {
    tool: "shell",
    toolKind: "execute",
    command: `npm test -- part-${seed % 40}`,
    decision: "allowed",
  };
  return {
    outputs,
    events: [
      { type: "visit.counted", payload: { visit, maxVisits: 50 } },
      {
        type: "stage.started",
        payload: {
          visit,
          kind: "leaf",
          mode: "inline",
          headCommit: null,
          baseCommit: null,
        },
      },
      step("running", { kind: "turn", stage, visit, requested: [], attempt }),
      {
        type: "session.started",
        payload: { sessionKey, sessionId: `s-${seed}`, replayed: false },
      },
      { type: "permission.decided", payload: allowed },
      {
        type: "permission.decided",
        payload:
          seed % 8 === 0
            ? { ...allowed, decision: "denied", reason: "not in the list" }
            : allowed,
      },
      {
        type: "turn.completed",
        payload: {
          kind: "stage",
          sessionKey,
          attempt,
          visit,
          prompt: text(2, 2000),
          reply: text(3, 2000),
          toolCalls: 12,
          usage: { costUsd: 0.25, inputTokens: 90_000, outputTokens: 2500 },
          durationMs: 240_000,
        },
      },
      {
        type: "check.ran",
        payload: {
          visit,
          attempt,
          name: "tests",
          command: "npm test",
          passed: seed % 5 !== 0,
          exitCode: seed % 5 === 0 ? 1 : 0,
          timedOut: false,
          durationMs: 30_000,
          output: text(4, 1500),
        },
      },
      { type: "output.accepted", payload: { visit, attempt, outputs } },
      { type: "stage.ended", payload: { visit, headCommit: null } },
      {
        type: "edge.chosen",
        payload: {
          scope: "root",
          from: stage,
          to: next,
          how: "code",
          options: [{ to: next }],
          kickback: false,
        },
      },
    ],
  };
}

/** One task from its request to its end, or to an open gate when `waits`. */
function writeTask(store, number, waits, events) {
  const taskId = store.newTaskId();
  const runId = `${taskId}/root`;
  const frame = {
    scope: "root",
    worker: "foreman",
    runId,
    results: {},
    gateAnswers: {},
  };
  const step = (status, phase) => ({
    type: "step.committed",
    payload: {
      step: phase.kind,
      status,
      position: { stack: [structuredClone(frame)], phase },
    },
  });
  const append = (list, about = {}) => {
    const context = {
      runId,
      worker: "foreman",
      adapter: "claude-code",
      model: "made-up-model",
      ...about,
    };
    events.left -= store.append(taskId, list, context).length;
  };
  append([
    {
      type: "task.created",
      payload: {
        request: textOf(number, 1200),
        name: `Made-up task ${number}`,
        position: { stack: [frame], phase: { kind: "edges", attempt: 1 } },
        factoryDigest: "0".repeat(64),
      },
    },
  ]);
  for (let at = 0; at < VISITS && events.left > 0; at += 1) {
    const work = at % 2 === 1 ? "implement" : "review";
    const stage = at === 0 ? "plan" : work;
    const after = stage === "implement" ? "review" : "implement";
    const next = at === VISITS - 1 ? "end" : after;
    const visit = Math.max(1, Math.ceil(at / 2));
    const seed = number * VISITS + at;
    const made = visitEvents({
      store,
      taskId,
      seed,
      visit,
      stage,
      next,
      step,
    });
    frame.results[stage] = { visit, outputs: made.outputs };
    append(
      [
        ...made.events,
        step("running", { kind: "edges", from: stage, attempt }),
      ],
      { stage },
    );
  }
  if (waits) {
    const gateId = store.newGateId();
    const at = { stage: "review", visit: 1, gate: "ship" };
    append(
      [
        {
          type: "gate.opened",
          payload: {
            gateId,
            gate: at.gate,
            mode: "completion",
            prompt: "Ship the change?",
            expectedOutputs: "approve or reject",
            answers: ["approve", "reject"],
            presented: textOf(number, 3000),
          },
        },
        step("waiting_gate", {
          kind: "wait",
          gateId,
          ...at,
          mode: "completion",
          index: 0,
          skip: [],
        }),
      ],
      { stage: at.stage },
    );
    return;
  }
  append([
    { type: "task.completed", payload: { result: "approved" } },
    step("completed", { kind: "done" }),
  ]);
}

/** Appends at least `wanted` events to the log of the one factory of `home`. */
export async function writeHistory(home, wanted) {
  const { openRuntime } = await built("runtime/runtime.js");
  const perTask = VISITS * 12 + 3;
  const tasks = Math.ceil(wanted / perTask);
  const began = Date.now() - DAYS * DAY_MS;
  let written = 0;
  const runtime = openRuntime({
    env: { ...process.env, OFS_HOME: home },
    now: () => began + Math.floor((written / tasks) * DAYS * DAY_MS),
  });
  try {
    const [factory] = runtime.factories();
    const store = runtime.store(factory);
    const events = { left: wanted };
    for (; events.left > 0; written += 1)
      writeTask(store, written, written >= tasks - WAITING, events);
    return store.maxSeq();
  } finally {
    await runtime.close();
  }
}
