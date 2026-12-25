/**
 * What a reader of the log sees of a scorer's grades (docs/measure.md, "Hidden until validated").
 * While a scorer is not validated, its labels, scores, reasons and what its judge answered are
 * taken out of every event before anything shows it, in a terminal, over MCP or through the
 * control room's server: whoever labels must not know what the judge said. The stored log is
 * complete; only the copy a reader gets is changed.
 */
import { createHash } from "node:crypto";
import type { HiddenGrade } from "../exec/events/measure.js";
import type { OfsEvent } from "../exec/events.js";
import { mayHoldGrades, withoutGrades } from "../exec/given-grades.js";
import type { RawEventRow, Store } from "../exec/store.js";
import { isObject } from "../load/json.js";
import { readFactoryTree } from "../load/loader.js";
import type { JsonObject } from "../model/types.js";
import {
  emptyScorerTally,
  scorerOfSession,
  type ScorerTally,
} from "../numbers/measure.js";
import { textOf } from "../numbers/payload.js";
import type { RegisteredFactory } from "../registry/config.js";
import { viewedSourceFolder } from "../registry/git.js";
import { covers } from "./agreement.js";
import type { EffectiveScorer } from "./scorers.js";
import {
  costWords,
  scorersIn,
  standingOf,
  talliesOf,
  type ScorerStanding,
} from "./standing.js";
import { failureWithoutAnswer, HIDDEN_TEXT, type JudgeNamed } from "./trust.js";

/** The events that hold a grade, or end a judgement without one. */
const JUDGEMENT_TYPES = ["score.recorded", "score.repeated", "score.failed"];
/** Every type whose copy may be changed. */
const VEILED_TYPES: readonly string[] = [
  ...JUDGEMENT_TYPES,
  "score.rejected",
  "turn.completed",
];
/**
 * The types that hold the grades of other tasks: what a proposing task, or a task of a loop, was
 * started with (docs/improve.md), and what a proposal's change is held to.
 */
const GIVEN_TYPES: readonly string[] = [
  "task.created",
  "turn.completed",
  "improvement.asked",
  "improvement.proposed",
  "task.from_proposal",
];

const NOT_COVERED =
  "the agreement record does not cover the rubric or the model this grade was made with";

type Tallies = ReadonlyMap<string, ScorerTally>;
type Verdict = JudgeNamed & { rubricDigest?: string | undefined };

/** Which grades of a factory may be shown, and what stands in the place of the others. */
export class GradeVeil {
  private readonly standings = new Map<string, ScorerStanding | undefined>();
  /** What `hidesEvent` found, by event, and `wasGiven`, by task. */
  private readonly events = new Map<string, boolean | undefined>();
  private readonly givenTasks = new Map<string, boolean>();
  private readonly scorers: readonly EffectiveScorer[] | undefined;
  private known: Tallies | undefined;
  private readonly read: () => Tallies;
  private readonly store: Store;

  /**
   * `scorers` are those of the factory's files, undefined when these cannot be read: then no grade
   * is shown, since nothing says that the rubric is still the one a person's labels are on.
   */
  constructor(
    store: Store,
    scorers: readonly EffectiveScorer[] | undefined,
    tallies: () => Tallies = () => talliesOf(store),
  ) {
    this.store = store;
    this.scorers = scorers;
    this.read = tallies;
  }

  tally(slug: string): ScorerTally {
    this.known ??= this.read();
    return this.known.get(slug) ?? emptyScorerTally(slug);
  }

  /** Undefined for a scorer the factory's files do not have. */
  standing(slug: string): ScorerStanding | undefined {
    if (!this.standings.has(slug)) {
      const scorer = this.scorers?.find((one) => one.slug === slug);
      this.standings.set(
        slug,
        scorer === undefined
          ? undefined
          : standingOf(this.store.paths, scorer, this.tally(slug)),
      );
    }
    return this.standings.get(slug);
  }

  /** Why the scorer is not validated; undefined when it is. */
  notValidated(slug: string): string | undefined {
    if (this.scorers === undefined)
      return "the factory's files cannot be read, so nothing says that its rubric is the labelled one";
    const standing = this.standing(slug);
    if (standing === undefined)
      return "the factory's files have no scorer of this name";
    const { validation } = standing;
    return validation.validated ? undefined : validation.reason;
  }

  /** Why this grade is not shown; undefined when it is. */
  hides(slug: string, verdict: Verdict): string | undefined {
    const why = this.notValidated(slug);
    if (why !== undefined) return why;
    const validation = this.standing(slug)?.validation;
    return validation?.validated === true && covers(validation.record, verdict)
      ? undefined
      : NOT_COVERED;
  }

  /** What stands in the place of a grade. */
  inPlace(slug: string, why: string): HiddenGrade {
    const standing = this.standing(slug);
    const tally = this.tally(slug);
    return {
      why,
      graded: tally.tasks.size,
      labelled: standing?.labelled ?? 0,
      needs: standing?.needs ?? 0,
      cost: costWords(tally.cost),
    };
  }

  /** Whether the event is a grade that is not shown; undefined when the log has no such event. */
  hidesEvent(eventId: string): boolean | undefined {
    if (!this.events.has(eventId)) {
      const row = this.store.rawEvent(eventId);
      this.events.set(eventId, row && this.graded(row) !== row);
    }
    return this.events.get(eventId);
  }

  /** The text of a request, or a prompt that holds one, without the grades that are not shown. */
  text(text: string): string {
    return withoutGrades(
      text,
      (eventId) => this.hidesEvent(eventId) !== false,
      HIDDEN_TEXT,
    );
  }

  /** The row as a reader may see it: itself, or a copy without the grades. */
  row(row: RawEventRow): RawEventRow {
    const own = this.graded(row);
    if (!GIVEN_TYPES.includes(own.type)) return own;
    return changed(own, (payload) => this.given(own, payload));
  }

  /** The event as a reader may see it. */
  event(event: OfsEvent): OfsEvent {
    if (![...VEILED_TYPES, ...GIVEN_TYPES].includes(event.type)) return event;
    const { seq, taskId, type } = event;
    const row = { seq, taskId, type, body: JSON.stringify(event) };
    const seen = this.row(row);
    if (seen === row) return event;
    // This very event written out, with only its payload's texts replaced, ids left out of its
    // lists and `hidden` set, which every reader of a grade looks for first (`concealed`).
    const copy: OfsEvent = JSON.parse(seen.body);
    return copy;
  }

  /** The row without the grade it is, or that its judge's turn holds. */
  private graded(row: RawEventRow): RawEventRow {
    if (!VEILED_TYPES.includes(row.type)) return row;
    return changed(row, (payload, event) => {
      const slug =
        row.type === "turn.completed"
          ? scorerOfSession(payload["sessionKey"])
          : textOf(payload["slug"]);
      if (slug === undefined) return payload;
      const why = this.hides(slug, this.verdictOf(row, event, slug));
      return why === undefined
        ? payload
        : concealed(row.type, payload, this.inPlace(slug, why));
    });
  }

  /** The payload of a task that was given grades of others, without those that are not shown. */
  private given(row: RawEventRow, payload: JsonObject): JsonObject {
    switch (row.type) {
      case "task.created": {
        const request = textOf(payload["request"]) ?? "";
        const seen = this.text(request);
        return seen === request ? payload : { ...payload, request: seen };
      }
      case "turn.completed":
        return this.prompted(row.taskId, payload);
      case "task.from_proposal": {
        const proposal = textOf(payload["proposal"]) ?? "";
        const asked = this.store
          .eventsOf(proposal, ["improvement.asked"])
          .flatMap((e) => e.payload.evidence);
        return payload["log"] !== undefined &&
          asked.some((id) => this.hidesEvent(id))
          ? { ...payload, log: HIDDEN_TEXT }
          : payload;
      }
      default:
        return this.shownIds(payload);
    }
  }

  /** The prompt of a turn holds the task's request. */
  private prompted(taskId: string, payload: JsonObject): JsonObject {
    const { prompt } = payload;
    if (!isObject(prompt) || !this.wasGiven(taskId)) return payload;
    const blob = textOf(prompt["blob"]);
    let text = textOf(prompt["text"]);
    try {
      if (blob !== undefined)
        text = this.store.readText({ sha256: "", size: 0, blob });
    } catch {
      return { ...payload, prompt: storedText(HIDDEN_TEXT) };
    }
    if (text === undefined) return payload;
    const seen = this.text(text);
    return seen === text ? payload : { ...payload, prompt: storedText(seen) };
  }

  private wasGiven(taskId: string): boolean {
    const known = this.givenTasks.get(taskId);
    if (known !== undefined) return known;
    const given = gradesGiven(this.store, taskId);
    this.givenTasks.set(taskId, given);
    return given;
  }

  /** What was asked of a proposal, or a version of it, without the events that are hidden grades. */
  private shownIds(payload: JsonObject): JsonObject {
    let out = payload;
    for (const key of ["cases", "evidence"]) {
      const all = payload[key];
      if (!Array.isArray(all)) continue;
      const shown = all.filter((one) => {
        const id = textOf(isObject(one) ? one["event"] : one);
        return id === undefined || this.hidesEvent(id) !== true;
      });
      if (shown.length < all.length) out = { ...out, [key]: shown };
    }
    return out;
  }

  /** What the grade was made under; for a judge's turn, that of the judgement it ended in. */
  private verdictOf(
    row: RawEventRow,
    event: JsonObject,
    slug: string,
  ): Verdict {
    const own = sourceOf(event);
    if (own.rubricDigest !== undefined) return own;
    // A judgement is written in one transaction: its turns, then its end.
    for (const next of this.store.rawTaskEvents(row.taskId, {
      afterSeq: row.seq,
      types: JUDGEMENT_TYPES,
    })) {
      const ended: unknown = JSON.parse(next.body);
      if (!isObject(ended) || !isObject(ended["payload"])) continue;
      if (ended["payload"]["slug"] === slug) return sourceOf(ended);
    }
    return own;
  }
}

function sourceOf(event: JsonObject): Verdict {
  const payload = isObject(event["payload"]) ? event["payload"] : {};
  return {
    rubricDigest: textOf(payload["rubricDigest"]),
    adapter: textOf(event["adapter"]),
    model: textOf(event["model"]),
  };
}

/** The row with what `change` makes of its payload; the row itself when that is the same one. */
function changed(
  row: RawEventRow,
  change: (payload: JsonObject, event: JsonObject) => JsonObject,
): RawEventRow {
  let event: unknown;
  try {
    event = JSON.parse(row.body);
  } catch {
    return row;
  }
  if (!isObject(event) || !isObject(event["payload"])) return row;
  const payload = change(event["payload"], event);
  return payload === event["payload"]
    ? row
    : { ...row, body: JSON.stringify({ ...event, payload }) };
}

/** Whether the task was started with grades of other tasks in its request, or its proposal was. */
function gradesGiven(store: Store, taskId: string): boolean {
  return store
    .eventsOf(taskId, ["task.created", "task.from_proposal"])
    .some((event) =>
      event.type === "task.created"
        ? mayHoldGrades(event.payload.request)
        : event.type === "task.from_proposal" &&
          gradesGiven(store, event.payload.proposal),
    );
}

/** A text as the log stores one. */
const storedText = (text: string) => ({
  sha256: createHash("sha256").update(text).digest("hex"),
  size: Buffer.byteLength(text),
  text,
});

/** One that says only that the real one is hidden. */
const hiddenText = () => storedText(HIDDEN_TEXT);

function concealed(
  type: string,
  payload: JsonObject,
  hidden: HiddenGrade,
): JsonObject {
  const place: JsonObject = { ...hidden };
  if (type === "turn.completed") {
    const out: JsonObject = { ...payload, reply: hiddenText() };
    // Asked again, the judge is told what of its last answer was not accepted.
    if (payload["attempt"] !== 1) out["prompt"] = hiddenText();
    return out;
  }
  const {
    label: _label,
    score: _score,
    passed: _passed,
    reason: said,
    ...rest
  } = payload;
  if (type === "score.rejected")
    return { ...rest, reason: HIDDEN_TEXT, hidden: place };
  if (type === "score.failed") {
    const reason = failureWithoutAnswer(textOf(said) ?? "");
    return { ...rest, reason, hidden: place };
  }
  return { ...rest, hidden: place };
}

/** The scorers of a registered factory, from its files as a viewer reads them. */
export function registeredScorers(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): EffectiveScorer[] | undefined {
  try {
    const root = viewedSourceFolder(entry, env);
    return root === undefined
      ? undefined
      : scorersIn(readFactoryTree(root).loaded);
  } catch {
    return undefined;
  }
}

/**
 * The veil over one task's events. It reads the factory's files only for a task that was scored, or
 * that was given the grades of others.
 */
export function veilOfTask(
  store: Store,
  taskId: string,
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
  tallies?: () => Tallies,
): Pick<GradeVeil, "row" | "event"> {
  const scored = store.rawTaskEvents(taskId, {
    types: [...JUDGEMENT_TYPES, "score.rejected"],
    limit: 1,
  });
  return scored.length === 0 && !gradesGiven(store, taskId)
    ? { row: (row) => row, event: (event) => event }
    : new GradeVeil(store, registeredScorers(entry, env), tallies);
}
