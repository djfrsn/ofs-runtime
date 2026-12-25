/**
 * Corrections of the model past turns ran on (`scripts/correct-models.mjs`, docs/cli.md): a file names
 * agent sessions and the model version each ran on, and every completed turn of such a session
 * that stands under another model gets a `turn.corrected` event. No event is changed.
 *
 * All of a file is added in one transaction, or nothing. A turn that already stands under the
 * file's model gets no event, so the same file adds nothing twice.
 */
import { NOT_ONE_LINE } from "../exec/gate-note-types.js";
import { newEvent, type EventOf } from "../exec/events.js";
import { rootRunId } from "../exec/ids.js";
import type { Store } from "../exec/store.js";
import {
  addTurnCost,
  emptyCost,
  emptyTaskSpend,
  foldTaskSpend,
  type CostSum,
} from "../numbers/index.js";
import type { RegisteredFactory } from "../registry/config.js";
import { commandActor } from "./actor.js";
import type { Runtime } from "./runtime.js";

/** One line of the file: a session, the model it ran on and where that is known from. */
interface ModelLine {
  line: number;
  session: string;
  model: string;
  source: string;
}

/** The turns that move from one model to another. */
interface ModelMove {
  /** The model they stand under now; null where their events name none. */
  from: string | null;
  to: string;
  turns: number;
  cost: CostSum;
}

/** What a file changes, or why it is refused. */
export interface CorrectionResult {
  /** Why the file is refused, a line each; nothing is added when there is one. */
  problems: string[];
  turns: number;
  tasks: number;
  /** The cost of those turns as the spend report counts it. */
  cost: CostSum;
  models: ModelMove[];
}

const FORM = "session id, model, where that is known from";

/** The lines of the file by session, and what is wrong with them. */
interface ReadFile {
  sessions: Map<string, ModelLine>;
  problems: string[];
}

/** Reads the file's lines. Empty ones are passed over. */
function readLines(text: string): ReadFile {
  const sessions = new Map<string, ModelLine>();
  const problems: string[] = [];
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    if (raw.trim() === "") continue;
    const line = index + 1;
    const [session = "", model = "", ...rest] = raw
      .split(",")
      .map((part) => part.trim());
    const source = rest.join(", ");
    if (session === "" || model === "" || source === "") {
      problems.push(`line ${line} is not "${FORM}"`);
      continue;
    }
    if (NOT_ONE_LINE.test(raw)) {
      problems.push(`line ${line} holds a control character`);
      continue;
    }
    const before = sessions.get(session);
    if (before === undefined)
      sessions.set(session, { line, session, model, source });
    else if (before.model !== model)
      problems.push(
        `line ${line} names session ${session} with ${model}, and line ${before.line} with ${before.model}`,
      );
  }
  return { sessions, problems };
}

/** One turn that a line corrects. */
interface TurnMove {
  taskId: string;
  turn: EventOf<"turn.completed">;
  from: string | null;
  usage: unknown;
  by: ModelLine;
}

const TURN_EVENTS = [
  "session.configured",
  "session.started",
  "session.resumed",
  "turn.completed",
  "turn.corrected",
] as const;

/**
 * The session the stored transcript names for a conversation whose sessions the log does not: a
 * judge's turn from before `session.configured` was recorded. Undefined when it names two.
 */
function transcriptSession(
  store: Store,
  taskId: string,
  sessionKey: string,
): string | undefined {
  const ids = new Set(
    store.turns(taskId, sessionKey).map(({ sessionId }) => sessionId),
  );
  const [only] = ids;
  return ids.size === 1 ? only : undefined;
}

/** The turns the lines move, and the lines whose session no event or turn names. */
interface FoundMoves {
  moves: TurnMove[];
  unknown: ModelLine[];
}

function findMoves(
  store: Store,
  sessions: ReadonlyMap<string, ModelLine>,
): FoundMoves {
  const moves: TurnMove[] = [];
  const unknown = new Map(sessions);
  for (const { id: taskId } of store.listTasks()) {
    const spend = emptyTaskSpend(taskId);
    const turns = new Map<string, EventOf<"turn.completed">>();
    for (const event of store.eventsOf(taskId, TURN_EVENTS)) {
      foldTaskSpend(spend, event);
      if (event.type === "turn.completed") turns.set(event.id, event);
      else if (event.type !== "turn.corrected")
        unknown.delete(event.payload.sessionId ?? "");
    }
    for (const { id = "", session, model, usage } of spend.turns) {
      const turn = turns.get(id);
      if (turn === undefined) continue;
      const ran =
        session ?? transcriptSession(store, taskId, turn.payload.sessionKey);
      const by = sessions.get(ran ?? "");
      if (by === undefined) continue;
      unknown.delete(by.session);
      if (model !== by.model)
        moves.push({ taskId, turn, from: model ?? null, usage, by });
    }
  }
  return { moves, unknown: [...unknown.values()] };
}

function summed(moves: readonly TurnMove[]): CostSum {
  const cost = emptyCost();
  for (const { usage } of moves) addTurnCost(cost, usage);
  return cost;
}

/** The moves by the model the turns leave and the one they go to, most turns first. */
function byModel(moves: readonly TurnMove[]): ModelMove[] {
  const models = new Map<string, ModelMove>();
  for (const { from, by, usage } of moves) {
    const key = JSON.stringify([from, by.model]);
    const move = models.get(key) ?? {
      from,
      to: by.model,
      turns: 0,
      cost: emptyCost(),
    };
    move.turns += 1;
    addTurnCost(move.cost, usage);
    models.set(key, move);
  }
  return [...models.values()].toSorted((a, b) => b.turns - a.turns);
}

const refused = (problems: string[]): CorrectionResult => ({
  problems,
  turns: 0,
  tasks: 0,
  cost: emptyCost(),
  models: [],
});

/**
 * What the file `text` changes in the log of `factory`. With `add` the corrections are added in
 * the transaction that found them; without it nothing is written.
 */
export function correctModels(
  runtime: Runtime,
  factory: RegisteredFactory,
  text: string,
  add: boolean,
): CorrectionResult {
  const { sessions, problems } = readLines(text);
  if (problems.length > 0) return refused(problems);
  const store = runtime.store(factory);
  const actor = commandActor(runtime);
  const correct = (): CorrectionResult => {
    const { moves, unknown } = findMoves(store, sessions);
    if (unknown.length > 0)
      return refused(
        unknown.map(
          ({ line, session }) =>
            `line ${line} names session ${session}, which the log of ${factory.name} does not have`,
        ),
      );
    if (add)
      for (const { taskId, turn, by } of moves) {
        const { model, source } = by;
        const payload = { turn: turn.id, seq: turn.seq, model, source, actor };
        store.append(taskId, [newEvent("turn.corrected", payload)], {
          runId: rootRunId(taskId),
        });
      }
    return {
      problems: [],
      turns: moves.length,
      tasks: new Set(moves.map(({ taskId }) => taskId)).size,
      cost: summed(moves),
      models: byModel(moves),
    };
  };
  return add ? store.transaction(correct) : correct();
}
