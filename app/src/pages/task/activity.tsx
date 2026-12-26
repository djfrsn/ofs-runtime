/**
 * The activity of a visit, or of the whole task: what happened in it, narrowed by kind, with the
 * rows of `activity-list.tsx`. While an agent is at work its tool calls are listed as it makes them.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Activity,
  type ActivityChip,
  ActivityChips,
  ActivityNote,
} from "../../kit/activity.tsx";
import { Switch } from "../../kit/choice.tsx";
import { Choices } from "../../kit/choices.tsx";
import { isPaused } from "../../data/under-way.ts";
import { useServices } from "../../shell/services.ts";
import { ActivityList } from "./activity-list.tsx";
import {
  type ActivityData,
  type ActivityOf,
  activityQuery,
} from "./activity-reads.ts";
import type { Named } from "./activity-row-parts.tsx";
import type { EventKind } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import { useSaid } from "./visit-reads.ts";
import { stageName } from "../../kit/stage-words.ts";

export type { Named } from "./activity-row-parts.tsx";

/** The chips, in the design's order, and the kind each asks the server for. */
const CHIPS: readonly (readonly [EventKind, string])[] = [
  ["turns", "Agent turns"],
  ["permissions", "Tool calls"],
  ["checks", "Checks"],
  ["commits", "Commits"],
  ["gates", "Gates"],
  ["errors", "Errors"],
  ["other", "Other"],
];

const ALL_KINDS: readonly EventKind[] = [
  ...CHIPS.map(([kind]) => kind),
  "runtime",
];

/** The kinds the server is asked for: none is every kind but the runtime's own steps. */
export function kindsAsked(
  chip: string,
  runtime: boolean,
): readonly EventKind[] {
  const one = CHIPS.find(([kind]) => kind === chip)?.[0];
  if (one !== undefined) return [one];
  return runtime ? ALL_KINDS : [];
}

type Counts = ActivityData["counts"];

/** How many rows there are with every kind listed. */
export const countAll = (counts: Counts, runtime: boolean): number =>
  CHIPS.reduce((sum, [kind]) => sum + counts[kind], 0) +
  (runtime ? counts.runtime : 0);

/** A kind there is nothing of has no chip, but for the one that is chosen. */
const chipsOf = (
  counts: Counts | undefined,
  chosen: string,
  runtime: boolean,
): ActivityChip[] => [
  { value: "all", label: "All", count: counts && countAll(counts, runtime) },
  ...CHIPS.filter(
    ([kind]) => kind === chosen || (counts !== undefined && counts[kind] > 0),
  ).map(([kind, label]) => ({
    value: kind,
    label,
    count: counts?.[kind],
  })),
];

interface ActivityProps {
  readonly factory: string;
  readonly task: TaskData;
  /** The visit that is open; none where the address names an event before the first stage. */
  readonly n: number | undefined;
  readonly stage: string | undefined;
  readonly named?: Named | undefined;
  /** The server's time when the task was last read. */
  readonly now: string;
  /** It stands in a row of the page that has its title. */
  readonly inRow?: boolean;
}

/** What is said in the place of the rows where there are none. */
function noRows(
  read: { readonly isError: boolean },
  answer: ActivityData | null | undefined,
  chip: string,
): string | undefined {
  if (read.isError) return "The events cannot be read.";
  if (answer === undefined) return "Loading the events…";
  if (answer === null)
    return "Not available: this server does not list the events of a visit.";
  if (answer.total > 0) return undefined;
  return chip === "all" ? "No event yet." : "No event of this kind.";
}

/** The address names a row of the activity, or what it lists: it is open from the start then. */
export function useActivityNamed(named: Named | undefined): boolean {
  const all = useSaid("events");
  const kind = useSaid("kind");
  return named !== undefined || all !== null || kind !== null;
}

/** What the list is narrowed to, as the address said it at first and a person changes it. */
function useNarrowed(n: number | undefined, named: Named | undefined) {
  const saidAll = useSaid("events") === "all";
  const saidKind = useSaid("kind");
  const [all, setAll] = useState(n === undefined || saidAll);
  const [chip, setChip] = useState(
    CHIPS.find(([kind]) => kind === saidKind)?.[0] ?? "all",
  );
  // An address may name one of the runtime's own steps, which are not listed otherwise.
  const [runtime, setRuntime] = useState(named?.kind === "runtime");
  const of: ActivityOf = all || n === undefined ? "all" : n;
  return { of, setAll, chip, setChip, runtime, setRuntime };
}

/** Whose events are listed: the visit's, where one is open, or the task's. */
const WhoseEvents = (props: {
  readonly of: ActivityOf;
  readonly stage: string | undefined;
  readonly inVisit: boolean;
  readonly onAll: (all: boolean) => void;
}) => (
  <Choices
    label="Whose events are listed"
    look="segments"
    value={props.of === "all" ? "task" : "visit"}
    onChange={(value) => props.onAll(value === "task")}
    items={[
      ...(props.inVisit
        ? [
            {
              value: "visit",
              label: `This visit of ${props.stage === undefined ? "the stage" : stageName(props.stage)}`,
              known: props.stage,
            },
          ]
        : []),
      { value: "task", label: "All events of this task" },
    ]}
  />
);

export function VisitActivity(props: ActivityProps) {
  const { factory, task, n, named } = props;
  const { ask } = useServices();
  const narrowed = useNarrowed(n, named);
  const { of, chip, runtime } = narrowed;
  const kinds = kindsAsked(chip, runtime);
  const read = useQuery({
    ...activityQuery(ask, { factory, task: task.id }, { of, kinds }, false),
    // The counts stay while the rows of another kind are read.
    placeholderData: (before, query) =>
      query?.queryKey[3] === of ? before : undefined,
  });
  const counted = read.data?.activity ?? undefined;
  const list = kinds.join(",");
  const answer = read.data?.kinds === list ? read.data.activity : undefined;
  const none = noRows(read, answer, chip);
  return (
    <Activity
      title={props.inRow === true ? undefined : "Activity"}
      label="Activity"
      live={counted?.live === true && !isPaused(task)}
      control={
        <Switch
          label="Runtime steps"
          checked={runtime}
          onChange={(event) => narrowed.setRuntime(event.currentTarget.checked)}
        />
      }
      scope={
        <WhoseEvents
          of={of}
          stage={props.stage}
          inVisit={n !== undefined}
          onAll={narrowed.setAll}
        />
      }
      chips={
        <ActivityChips
          label="The kinds of event that are listed"
          chips={chipsOf(counted?.counts, chip, runtime)}
          value={chip}
          onChange={narrowed.setChip}
        />
      }
    >
      {none !== undefined && <ActivityNote text={none} />}
      {answer != null && none === undefined && (
        <ActivityList
          key={`${of}/${list}`}
          factory={factory}
          task={task}
          of={of}
          kinds={kinds}
          brief={answer}
          named={named}
          now={props.now}
        />
      )}
    </Activity>
  );
}
