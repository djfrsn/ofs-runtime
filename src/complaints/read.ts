/**
 * The read side of the complaints, for `ofs complaints` and the control room: the groups of one
 * factory with their reports, what a person decided about each, and how its fix stands. Reads the
 * event log through a `StoreSource` (the read-only home works) and the factory's files (parsed, not
 * resolved); writes nothing.
 */
import { complaintsAsked } from "../exec/complaints.js";
import type { Complaint, ComplaintWeight } from "../exec/events/complaint.js";
import { landedOf } from "../exec/landed.js";
import {
  TERMINAL_STATUSES,
  type Store,
  type TaskStatus,
} from "../exec/store.js";
import { sumTurnCosts, type TurnCostTotals } from "../exec/turn-cost.js";
import type { RegisteredFactory } from "../registry/config.js";
import { viewedSourceFolder } from "../registry/git.js";
import {
  factoryRef,
  LookupError,
  storedLabels,
  storeOf,
  type FactoryRef,
  type StoreSource,
} from "../runtime/records.js";
import type { About } from "./about.js";
import {
  COMPLAINT_EVENTS,
  GROUP_ID,
  groupComplaints,
  titleOf,
  type ComplaintEvent,
  type Dismissal,
  type EventGroup,
} from "./groups.js";
import { kindNamed, type ComplaintKind } from "../exec/complaint-kinds.js";
import { endedSortings, lastSorting } from "./sort.js";

/** One complaint, with the task whose agent made it. */
/** A kind, as a list shows it. */
type KindView = Pick<ComplaintKind, "id" | "label">;

export interface ReportView extends Omit<Complaint, "kind"> {
  eventId: string;
  /** The one its agent gave, else "something else". */
  kind: KindView;
  at: string;
  task: { id: string; ticket?: string; name?: string };
  stage?: string;
  worker?: string;
}

/** The task that fixes a group: of several, the one that began last, a retry and a reopening included. */
export interface FixView {
  taskId: string;
  at: string;
  status: TaskStatus;
  /**
   * `running` until the task ends, `landed` when its log says that its change is on its target, else
   * `completed`, `failed` or `cancelled`.
   */
  state: "running" | "landed" | "completed" | "failed" | "cancelled";
}

export interface GroupView {
  id: string;
  about: About;
  /** The kind its agents gave; "something else" when none of them gave one. */
  kind: KindView;
  /** What it is about, in one line: a small model's words once it is sorted. */
  title: string;
  /** How much it slows the work, and why in one line; absent until it is sorted. */
  weight?: ComplaintWeight;
  reason?: string;
  /** How often it was reported, and in how many tasks. */
  reports: number;
  tasks: number;
  /** What the reports said it cost, each text once, oldest first. */
  costs: string[];
  firstAt: string;
  lastAt: string;
  /** Oldest first. */
  complaints: ReportView[];
  /** The newest dismissal. In a list, new complaints came in after it. */
  dismissed?: Dismissal;
  /** Put away: no complaint came in since the dismissal. */
  away: boolean;
  fix?: FixView;
}

/** How the factory's complaints were sorted. */
export interface SortingView {
  /** Complaints that no model has placed yet. */
  waiting: number;
  /** What every sorting so far cost. */
  cost: TurnCostTotals;
  /** The last time a model was asked; `unfinished`: it runs, or the runner was stopped in it. */
  last?: {
    at: string;
    state: "sorted" | "failed" | "unfinished";
    /** Why it failed. */
    reason?: string;
    adapter?: string;
    model?: string;
  };
}

export interface ComplaintList {
  factory: FactoryRef;
  /** Whether the factory's agents are asked (`x-ofs.complaints`); absent when its files cannot be read. */
  asked?: boolean;
  /**
   * What slows the work most first, then what the most tasks met, then the one reported last; what
   * no model has weighed comes after the rest. Without those that are put away.
   */
  groups: GroupView[];
  /** How many groups are put away. */
  away: number;
  sorting: SortingView;
}

function fixView(
  store: Store,
  fix: EventGroup["fixes"][number],
): FixView | undefined {
  const task = store.getTask(fix.taskId);
  if (task === undefined) return undefined;
  const { status } = task;
  if (!TERMINAL_STATUSES.includes(status))
    return { ...fix, status, state: "running" };
  if (landedOf(store, task) !== undefined)
    return { ...fix, status, state: "landed" };
  return {
    ...fix,
    status,
    state: status === "failed" || status === "cancelled" ? status : "completed",
  };
}

const kindView = (kind: string | undefined): KindView => {
  const { id, label } = kindNamed(kind);
  return { id, label };
};

function groupView(store: Store, group: EventGroup): GroupView {
  const { id, about, reports, dismissed, away, fixes } = group;
  const complaints = reports.map((event): ReportView => {
    const { what, how, cost, kind } = event.payload;
    const task = { id: event.taskId, ...storedLabels(store, event.taskId) };
    const view: ReportView = {
      eventId: event.id,
      at: event.time,
      kind: kindView(kind),
      task,
      what,
      how,
      cost,
    };
    if (event.stage !== undefined) view.stage = event.stage;
    if (event.worker !== undefined) view.worker = event.worker;
    return view;
  });
  const view: GroupView = {
    id,
    about,
    kind: kindView(group.kind),
    title: titleOf(group),
    reports: reports.length,
    tasks: new Set(reports.map(({ taskId }) => taskId)).size,
    costs: [...new Set(complaints.map(({ cost }) => cost))],
    firstAt: complaints[0]?.at ?? "",
    lastAt: complaints.at(-1)?.at ?? "",
    complaints,
    away,
  };
  if (group.weight !== undefined) view.weight = group.weight;
  if (group.reason !== undefined) view.reason = group.reason;
  if (dismissed !== undefined) view.dismissed = dismissed;
  // One fix runs at a time, and an older one may be retried or opened again after a newer one ended:
  // the one that began last says how the group stands.
  const started = ({ taskId }: { taskId: string }) =>
    store
      .eventsOf(taskId, [
        "complaint.fix_started",
        "task.retried",
        "task.reopened",
      ])
      .at(-1)?.seq ?? 0;
  const fixed = fixes
    .toSorted((a, b) => started(a) - started(b))
    .flatMap((fix) => fixView(store, fix) ?? [])
    .at(-1);
  if (fixed !== undefined) view.fix = fixed;
  return view;
}

const RANK = { high: 0, medium: 1, low: 2 } satisfies Record<
  ComplaintWeight,
  number
>;
const rankOf = ({ weight }: GroupView): number =>
  weight === undefined ? 3 : RANK[weight];

/** Every group of the factory's log, those put away too: the worst first (`ComplaintList.groups`). */
function complaintGroups(
  store: Store,
  events: readonly ComplaintEvent[] = store.factoryEventsOf(COMPLAINT_EVENTS),
): GroupView[] {
  return groupComplaints(events)
    .map((group) => groupView(store, group))
    .toSorted(
      (a, b) =>
        rankOf(a) - rankOf(b) ||
        b.tasks - a.tasks ||
        b.lastAt.localeCompare(a.lastAt) ||
        a.id.localeCompare(b.id),
    );
}

/** How the sortings went, from the same events as the groups. */
function sortingView(events: readonly ComplaintEvent[]): SortingView {
  // One whose turn broke off counts too: what it cost is not known.
  const turns = endedSortings(events);
  const view: SortingView = {
    waiting: groupComplaints(events).reduce(
      (sum, { unsorted }) => sum + unsorted.size,
      0,
    ),
    cost: sumTurnCosts(turns.map(({ payload }) => payload.usage)),
  };
  const { started, ended } = lastSorting(events);
  if (started === undefined) return view;
  const { adapter, model } = ended ?? started;
  view.last = { at: started.time, state: "unfinished" };
  if (ended !== undefined)
    view.last.state = ended.type === "complaint.sorted" ? "sorted" : "failed";
  if (ended?.type === "complaint.sort_failed")
    view.last.reason = ended.payload.reason;
  if (adapter !== undefined) view.last.adapter = adapter;
  if (model !== undefined) view.last.model = model;
  return view;
}

/** The group of the factory's list that `id` names. */
export function groupNamed(
  store: Store | undefined,
  id: string,
  factory: string,
): GroupView {
  if (!GROUP_ID.test(id))
    throw new LookupError(
      `${JSON.stringify(id)} is not a group of complaints (their ids look like c-1a2b3c4d; see: ofs complaints)`,
    );
  const found =
    store === undefined
      ? undefined
      : complaintGroups(store).find((group) => group.id === id);
  if (found === undefined)
    throw new LookupError(
      `no group of complaints ${id} in ${factory} (see: ofs complaints)`,
    );
  return found;
}

/** Whether the factory's files ask its agents; undefined when they cannot be read. */
export async function askedIn(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): Promise<boolean | undefined> {
  const root = viewedSourceFolder(entry, env);
  if (root === undefined) return undefined;
  const { loadFactory } = await import("../load/index.js");
  const { loaded } = await loadFactory(root);
  return loaded === undefined
    ? undefined
    : complaintsAsked(loaded.factory.data);
}

/** The list of one factory, as `ofs complaints --json` prints it and the control room reads it. */
export async function complaintList(
  source: StoreSource,
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): Promise<ComplaintList> {
  const store = storeOf(source, entry);
  const { all, sorting } =
    store === undefined
      ? { all: [], sorting: sortingView([]) }
      : store.snapshot(() => {
          const events = store.factoryEventsOf(COMPLAINT_EVENTS);
          return {
            all: complaintGroups(store, events),
            sorting: sortingView(events),
          };
        });
  const groups = all.filter(({ away }) => !away);
  const list: ComplaintList = {
    factory: factoryRef(entry),
    groups,
    away: all.length - groups.length,
    sorting,
  };
  const asked = await askedIn(entry, env);
  if (asked !== undefined) list.asked = asked;
  return list;
}
