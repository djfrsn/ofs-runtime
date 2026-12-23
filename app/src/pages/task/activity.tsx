/**
 * The activity of a visit: its events, by pages, narrowed by kind; or all the events of the task.
 * An event of a kind the page does not know is a row like any other, with what it carries as text.
 * The address of one event brings its row into view once, and marks it.
 */
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  type ActivityChip,
  ActivityChips,
  ActivityMore,
  ActivityNote,
  ActivityQuote,
  ActivityRow,
  ActivityRows,
  ActivityShows,
  ActivityText,
  RowButton,
  ShowButton,
} from "../../kit/activity.tsx";
import type { ActivityTone, Word } from "../../kit/activity.tsx";
import { Switch } from "../../kit/choice.tsx";
import { Choices } from "../../kit/choices.tsx";
import { taskAddress } from "../../shell/address.ts";
import {
  type EventKind,
  EVENTS_PAGE,
  type ListedEventData,
  type VisitDepthData,
} from "./depth-reads.ts";
import {
  clockText,
  type EventText,
  rowOf,
  sizeText,
  unknownText,
} from "./event-words.ts";
import {
  type Events,
  type Scope,
  useEventText,
  useEvents,
  useRawEvent,
  useSaid,
} from "./visit-reads.ts";

/** The chips, in the design's order, and the kind each asks the server for. */
const CHIPS: readonly (readonly [EventKind, string])[] = [
  ["turns", "Agent turns"],
  ["checks", "Checks"],
  ["permissions", "Permissions"],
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

/** How many events the list can hold with that chip chosen. */
export function countAsked(
  counts: VisitDepthData["counts"],
  total: number,
  chip: string,
  runtime: boolean,
): number {
  const one = CHIPS.find(([kind]) => kind === chip)?.[0];
  if (one !== undefined) return counts[one];
  return runtime ? total : total - counts.runtime;
}

function chipsOf(
  depth: VisitDepthData | undefined,
  runtime: boolean,
): ActivityChip[] {
  return [
    {
      value: "all",
      label: "All",
      count: depth && countAsked(depth.counts, depth.total, "all", runtime),
    },
    ...CHIPS.map(([kind, label]) => ({
      value: kind,
      label,
      count: depth?.counts[kind],
    })),
  ];
}

function ShownText(props: {
  readonly task: string;
  readonly event: string;
  readonly text: EventText;
}) {
  const { text, note } = useEventText(
    props.task,
    props.event,
    props.text.path,
    true,
  );
  return (
    <ActivityText
      label={props.text.label.replace("Show", "The")}
      text={text}
      note={note}
    />
  );
}

function Stored(props: { readonly task: string; readonly event: string }) {
  const { text, note } = useRawEvent(props.task, props.event, true);
  return <ActivityText label="The stored event" text={text} note={note} />;
}

const COPY = {
  no: "Copy link",
  yes: "Copied",
  refused: "Not copied",
} satisfies Readonly<Record<string, string>>;

/** What a person can do with a row: copy its address, and see the event as it is stored. */
function RowActions(props: {
  readonly address: string;
  readonly what: string;
  readonly stored: boolean;
  readonly onStored: (stored: boolean) => void;
}) {
  const [copied, setCopied] = useState<keyof typeof COPY>("no");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        new URL(props.address, window.location.href).href,
      );
      setCopied("yes");
    } catch {
      setCopied("refused");
    }
  };
  return (
    <>
      <RowButton
        text={COPY[copied]}
        of={props.what}
        onClick={() => void copy()}
      />
      <RowButton
        text="View JSON"
        of={props.what}
        pressed={props.stored}
        onClick={() => props.onStored(!props.stored)}
      />
    </>
  );
}

/** The texts an event carries by reference: a button for each, and the one that is shown. */
function RowTexts(props: {
  readonly task: string;
  readonly event: string;
  readonly texts: readonly EventText[];
}) {
  const [path, setPath] = useState<string | undefined>();
  const shown = props.texts.find((one) => one.path === path);
  if (props.texts.length === 0) return null;
  return (
    <>
      <ActivityShows>
        {props.texts.map((one) => {
          const open = path === one.path;
          const label = open ? one.label.replace("Show", "Hide") : one.label;
          const size = one.size === undefined ? "" : ` · ${sizeText(one.size)}`;
          return (
            <ShowButton
              key={one.path}
              text={label + size}
              shown={open}
              onClick={() => setPath(open ? undefined : one.path)}
            />
          );
        })}
      </ActivityShows>
      {shown !== undefined && (
        <ShownText
          key={shown.path}
          task={props.task}
          event={props.event}
          text={shown}
        />
      )}
    </>
  );
}

/** How the row of an event of a kind the page does not know is drawn: its type, as it was sent. */
function unknownRow(event: ListedEventData) {
  const tone: ActivityTone = "unknown";
  const words: Word[] = [
    { code: event.type },
    { quiet: " · unknown event kind, shown as sent" },
  ];
  return {
    icon: undefined,
    tone,
    hue: undefined,
    words,
    quote: undefined,
    texts: undefined,
  };
}

function Row(props: {
  readonly factory: string;
  readonly task: string;
  readonly event: ListedEventData;
  /** The rows are of more than one stage: each says which it is of. */
  readonly across: boolean;
  readonly marked: boolean;
  readonly onDrawn?: ((row: HTMLLIElement | null) => void) | undefined;
}) {
  const { factory, task, event } = props;
  const [stored, setStored] = useState(false);
  const known = rowOf(event);
  const row = known ?? unknownRow(event);
  const time = clockText(event.time);
  return (
    <ActivityRow
      ref={props.marked ? props.onDrawn : undefined}
      id={`event-${event.id}`}
      time={time}
      at={event.time}
      icon={row.icon}
      tone={row.tone}
      hue={row.hue}
      from={props.across ? event.stage : undefined}
      words={row.words}
      actions={
        <RowActions
          address={taskAddress(factory, task, event.id)}
          what={`the event of ${time}`}
          stored={stored}
          onStored={setStored}
        />
      }
      marked={props.marked}
    >
      {known === undefined && (
        <ActivityText
          label={`What ${event.type} carries`}
          text={unknownText(event)}
        />
      )}
      {row.quote !== undefined && <ActivityQuote text={row.quote} />}
      <RowTexts task={task} event={event.id} texts={row.texts ?? []} />
      {stored && <Stored task={task} event={event.id} />}
    </ActivityRow>
  );
}

/** The event an address names: its id, and its place in the log. */
export interface Named {
  readonly id: string;
  readonly seq: number;
}

interface ActivityProps {
  readonly factory: string;
  readonly task: string;
  /** The visit that is open; none where the address names an event before the first stage. */
  readonly n: number | undefined;
  readonly stage: string | undefined;
  /** The visit in depth: its counts. Null from a server that does not have it. */
  readonly depth: VisitDepthData | null | undefined;
  /** Changes when the task's log grows. */
  readonly version: unknown;
  readonly named?: Named | undefined;
}

/** What the list is narrowed to, as the address said it at first and a person changes it. */
function useNarrowed(n: number | undefined) {
  const saidAll = useSaid("events") === "all";
  const saidKind = useSaid("kind");
  const [all, setAll] = useState(n === undefined || saidAll);
  const [chip, setChip] = useState(
    CHIPS.find(([kind]) => kind === saidKind)?.[0] ?? "all",
  );
  const [runtime, setRuntime] = useState(false);
  const scope: Scope =
    all || n === undefined ? { kind: "task" } : { kind: "visit", n };
  return { scope, setAll, chip, setChip, runtime, setRuntime };
}

/**
 * The event the address names is in the list: an event of the runtime's own steps, or of a kind
 * the list is narrowed away from, is hidden until those are shown, so the address shows them.
 */
function useNamedShown(
  named: Named | undefined,
  list: Events,
  narrowed: ReturnType<typeof useNarrowed>,
) {
  const { scope, chip, setChip, runtime, setRuntime } = narrowed;
  const inVisit = scope.kind === "visit";
  const found = list.events.some((e) => e.id === named?.id);
  const passed =
    named !== undefined && (list.done || list.reached >= named.seq);
  const settled = !list.loading && !list.waiting;
  const hidden = inVisit && passed && !found && settled;
  useEffect(() => {
    if (!hidden) return;
    if (chip !== "all") setChip("all");
    else if (!runtime) setRuntime(true);
  }, [hidden, chip, runtime, setChip, setRuntime]);
}

/** How many events there are, in words, beside the title. */
function countWords(inVisit: boolean, depth: ActivityProps["depth"]): string {
  if (!inVisit) return "every event of this task";
  if (!depth) return "the events of this visit";
  return `${depth.total.toLocaleString("en-US")} events in this visit`;
}

/** Under the rows: how many are shown of how many, and the way to more. */
function footOf(list: Events, total: number | null | undefined) {
  if (list.waiting || list.missing || list.failed) return undefined;
  const shown = list.events.length.toLocaleString("en-US");
  const known = total !== undefined && total !== null;
  const rest = known ? Math.max(0, total - list.events.length) : undefined;
  const next =
    rest === undefined
      ? "Show more"
      : `Show ${Math.min(rest, EVENTS_PAGE)} more`;
  return (
    <ActivityMore
      text={
        known
          ? `Showing ${shown} of ${total.toLocaleString("en-US")} events`
          : `Showing ${shown} events`
      }
      more={list.done ? undefined : next}
      busy={list.loading}
      onMore={list.more}
    />
  );
}

/** What is said in the place of the rows where there are none. */
function noRows(list: Events, chip: string): string | undefined {
  if (list.waiting) return "Loading the events…";
  if (list.failed) return "The events cannot be read.";
  if (list.missing)
    return "Not available: this server does not list the events of a visit.";
  if (list.events.length > 0) return undefined;
  return chip === "all"
    ? "No event yet."
    : "No event of this kind in this visit.";
}

export function VisitActivity(props: ActivityProps) {
  const { factory, task, n, depth, named } = props;
  const narrowed = useNarrowed(n);
  const { scope, setAll, chip, setChip, runtime, setRuntime } = narrowed;
  const inVisit = scope.kind === "visit";
  const list = useEvents(
    task,
    scope,
    inVisit ? kindsAsked(chip, runtime) : [],
    inVisit ? depth?.total : props.version,
    named?.seq,
  );
  useNamedShown(named, list, narrowed);
  // Once, after its row is drawn; nothing else moves.
  const scrolled = useRef(false);
  const drawn = (row: HTMLLIElement | null) => {
    if (row === null || scrolled.current) return;
    scrolled.current = true;
    row.scrollIntoView({ block: "center" });
  };
  const counted = inVisit ? (depth ?? undefined) : undefined;
  const total =
    counted && countAsked(counted.counts, counted.total, chip, runtime);
  const visitChoice =
    n === undefined
      ? []
      : [
          {
            value: "visit",
            label: `This visit of ${props.stage ?? "the stage"}`,
          },
        ];
  const none = noRows(list, chip);
  return (
    <Activity
      title="Activity"
      count={countWords(inVisit, depth)}
      control={
        <Switch
          label="Runtime steps"
          checked={inVisit ? runtime : true}
          disabled={!inVisit}
          onChange={(event) => setRuntime(event.currentTarget.checked)}
        />
      }
      scope={
        <Choices
          label="Whose events are listed"
          look="segments"
          value={inVisit ? "visit" : "task"}
          onChange={(value) => setAll(value === "task")}
          items={[
            ...visitChoice,
            { value: "task", label: "All events of this task" },
          ]}
        />
      }
      chips={
        <ActivityChips
          label="The kinds of event that are listed"
          chips={chipsOf(counted, runtime)}
          value={chip}
          onChange={setChip}
          notBuilt={!inVisit}
        />
      }
      foot={footOf(list, total)}
    >
      {none !== undefined && <ActivityNote text={none} />}
      {list.events.length > 0 && (
        <ActivityRows label="The events, oldest first">
          {list.events.map((event) => (
            <Row
              key={event.id}
              factory={factory}
              task={task}
              event={event}
              across={!inVisit}
              marked={event.id === named?.id}
              onDrawn={drawn}
            />
          ))}
        </ActivityRows>
      )}
    </Activity>
  );
}
