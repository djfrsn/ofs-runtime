/**
 * The read side of the complaints, for `ofs complaints` and the control room: the groups of one
 * factory with their reports, what a person decided about each, and how its fix stands. Reads the
 * event log through a `StoreSource` (the read-only home works) and the factory's files (parsed, not
 * resolved); writes nothing.
 */
import { complaintsAsked } from "../exec/complaints.js";
import type { Complaint } from "../exec/events/complaint.js";
import { landedOf } from "../exec/landed.js";
import {
  TERMINAL_STATUSES,
  type Store,
  type TaskStatus,
} from "../exec/store.js";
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
  type Dismissal,
  type EventGroup,
} from "./groups.js";

/** One complaint, with the task whose agent made it. */
export interface ReportView extends Complaint {
  eventId: string;
  at: string;
  task: { id: string; ticket?: string; name?: string };
  stage?: string;
  worker?: string;
}

/** The task that fixes a group: of several, the one started or retried last. */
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

export interface ComplaintList {
  factory: FactoryRef;
  /** Whether the factory's agents are asked (`x-ofs.complaints`); absent when its files cannot be read. */
  asked?: boolean;
  /** Most reported first, then the one reported last. Without those that are put away. */
  groups: GroupView[];
  /** How many groups are put away. */
  away: number;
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

function groupView(
  store: Store,
  { id, about, reports, dismissed, away, fixes }: EventGroup,
): GroupView {
  const complaints = reports.map((event): ReportView => {
    const { what, how, cost } = event.payload;
    const task = { id: event.taskId, ...storedLabels(store, event.taskId) };
    const view: ReportView = {
      eventId: event.id,
      at: event.time,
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
    reports: reports.length,
    tasks: new Set(reports.map(({ taskId }) => taskId)).size,
    costs: [...new Set(complaints.map(({ cost }) => cost))],
    firstAt: complaints[0]?.at ?? "",
    lastAt: complaints.at(-1)?.at ?? "",
    complaints,
    away,
  };
  if (dismissed !== undefined) view.dismissed = dismissed;
  // One fix runs at a time, and an older one may be retried after a newer one ended: the one
  // started or retried last says how the group stands.
  const started = ({ taskId }: { taskId: string }) =>
    store.eventsOf(taskId, ["complaint.fix_started", "task.retried"]).at(-1)
      ?.seq ?? 0;
  const fixed = fixes
    .toSorted((a, b) => started(a) - started(b))
    .flatMap((fix) => fixView(store, fix) ?? [])
    .at(-1);
  if (fixed !== undefined) view.fix = fixed;
  return view;
}

/** Every group of the factory's log, those put away too: most reported first, then the newest. */
function complaintGroups(store: Store): GroupView[] {
  return groupComplaints(store.factoryEventsOf(COMPLAINT_EVENTS))
    .map((group) => groupView(store, group))
    .toSorted(
      (a, b) =>
        b.reports - a.reports ||
        b.lastAt.localeCompare(a.lastAt) ||
        a.id.localeCompare(b.id),
    );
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
  const all =
    store === undefined ? [] : store.snapshot(() => complaintGroups(store));
  const groups = all.filter(({ away }) => !away);
  const list: ComplaintList = {
    factory: factoryRef(entry),
    groups,
    away: all.length - groups.length,
  };
  const asked = await askedIn(entry, env);
  if (asked !== undefined) list.asked = asked;
  return list;
}
