/**
 * The tasks as the columns of the board: which column a task stands in, and which columns there are,
 * in the order of the blueprint. Pure, so each rule is tested alone.
 */
import { YOURS } from "../../data/doing.ts";
import type { BoardColumn } from "../../kit/board.tsx";
import type { LongRow } from "../../kit/long-rows.tsx";
import type { Place } from "../../kit/place.ts";
import { stageName } from "../../kit/stage-words.ts";
import { type Filters, narrowed, type TabId } from "./filters.ts";
import { type Listed, tasksFor } from "./model.ts";
import type { BlueprintData } from "../task/reads.ts";

type StageData = Pick<BlueprintData["stages"][number], "name" | "kind">;

/** A row with its column on the board. A row of the list has none. */
export interface Placed extends LongRow {
  readonly column?: string | undefined;
  /** The line it gives its column. */
  readonly note?: string | undefined;
}

/** The columns that are no stage; their ids too, which no stage can have. */
const NOT_STARTED = "Not started";
const FINISHED = "Finished";
/** The ids of the columns of stages, whatever a factory calls a stage. */
const ofStage = (stage: string) => `stage ${stage}`;

/** The most cards of finished tasks: the list has all of them. */
export const MOST_FINISHED = 20;

const ENDED: ReadonlySet<TabId | undefined> = new Set<TabId>([
  "completed",
  "failed",
  "cancelled",
]);

/** Whether the list under this tab has finished tasks and no others. */
export const listsFinished = ({ tab }: Pick<Filters, "tab">): boolean =>
  ENDED.has(tab);

/**
 * Whether the board has the finished tasks: they were switched on, or asked for by their tab or by
 * a link that chose its tasks one by one.
 */
export const showsFinished = (
  { tab, ids }: Pick<Filters, "tab" | "ids">,
  switched: boolean,
): boolean => switched || ENDED.has(tab) || ids.length > 0;

/**
 * A task that was retried or whose gate was answered is queued at a stage: it stands there, and only
 * one that has been at none has not started.
 */
function placed({ task, tab, row }: Listed): Placed {
  if (ENDED.has(tab)) return { ...row, column: FINISHED };
  const waits =
    tab === "blocked"
      ? YOURS.blocked
      : tab === "waiting_gate"
        ? YOURS.waiting
        : undefined;
  if (task.stage !== undefined)
    return { ...row, column: ofStage(task.stage), note: waits };
  return {
    ...row,
    column: NOT_STARTED,
    note: tab === "queued" ? row.pill?.detail : waits,
  };
}

/** The cards the filters leave, in their order, with the finished ones or without. */
export const cardsFor = (
  list: readonly Listed[],
  filters: Filters,
  finished: boolean,
): Placed[] =>
  tasksFor(list, filters)
    .filter(({ tab }) => finished || !ENDED.has(tab))
    .map(placed);

/** While the reader is at the board a card says what is so now, where it stood before. */
export const inPlace = (now: Placed, was: Placed): Placed =>
  now.column === was.column && now.note === was.note
    ? now
    : { ...now, column: was.column, note: was.note };

/** Whether to say why there is no card, and not to draw a board of empty stages. */
export const saysNone = (cards: readonly Placed[], filters: Filters): boolean =>
  cards.length === 0 && (filters.tab !== "all" || narrowed(filters));

export function columnsOf(
  cards: readonly Placed[],
  of: {
    /** Those of the blueprint, in its order. */
    readonly stages: readonly StageData[];
    readonly finished: boolean;
    /** The list of the same tasks. */
    readonly list: Place;
    /** Whether that list has the finished tasks and no others. */
    readonly listsFinished: boolean;
  },
): BoardColumn[] {
  const standing = new Map<string, Placed[]>();
  for (const card of cards) {
    const { column = NOT_STARTED } = card;
    const here = standing.get(column);
    if (here === undefined) standing.set(column, [card]);
    else here.push(card);
  }
  const column = (id: string, name: string, detail?: string): BoardColumn => {
    const here = standing.get(id) ?? [];
    const note = here.find((card) => card.note !== undefined)?.note;
    return { id, name, detail, note, cards: here };
  };
  const stage = (name: string) => column(ofStage(name), stageName(name), name);
  // A scope is where its stages are: a task stands at it only until the first of them begins.
  const known = of.stages
    .filter(({ name, kind }) => kind === "leaf" || standing.has(ofStage(name)))
    .map(({ name }) => stage(name));
  const taken = new Set(known.map(({ id }) => id));
  // Those the blueprint no longer has, so that no task is missing.
  const lost = [...standing.keys()]
    .filter((id) => id.startsWith(ofStage("")) && !taken.has(id))
    .toSorted()
    .map((id) => stage(id.slice(ofStage("").length)));
  return [
    column(NOT_STARTED, NOT_STARTED),
    ...known,
    ...lost,
    ...(of.finished ? [lastOnes(column(FINISHED, FINISHED), of)] : []),
  ];
}

function lastOnes(
  all: BoardColumn,
  of: { readonly list: Place; readonly listsFinished: boolean },
): BoardColumn {
  const { length } = all.cards;
  if (length <= MOST_FINISHED) return all;
  return {
    ...all,
    cards: all.cards.slice(0, MOST_FINISHED),
    more: {
      count: length,
      text: of.listsFinished
        ? `All ${length.toLocaleString("en-US")} in the list`
        : "More in the list",
      to: of.list,
    },
  };
}
