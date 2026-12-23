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
import { Switch } from "../../kit/choice.tsx";
import { Choices } from "../../kit/choices.tsx";
import { taskAddress } from "../../shell/address.ts";
import type {
  EventKind,
  ListedEventData,
  VisitDepthData,
} from "./depth-reads.ts";
import {
  clockText,
  type EventText,
  rowOf,
  sizeText,
  unknownText,
} from "./event-words.ts";
import {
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
  const [text, setText] = useState<string | undefined>();
  const [stored, setStored] = useState(false);
  const [copied, setCopied] = useState<"no" | "yes" | "refused">("no");
  const row = rowOf(event);
  const time = clockText(event.time);
  const what = `the event of ${time}`;
  const copy = async () => {
    const address = taskAddress(factory, task, event.id);
    try {
      await navigator.clipboard.writeText(
        new URL(address, window.location.href).href,
      );
      setCopied("yes");
    } catch {
      setCopied("refused");
    }
  };
  const actions = (
    <>
      <RowButton
        text={
          copied === "yes"
            ? "Copied"
            : copied === "refused"
              ? "Not copied"
              : "Copy link"
        }
        of={what}
        onClick={() => void copy()}
      />
      <RowButton
        text="View JSON"
        of={what}
        pressed={stored}
        onClick={() => setStored(!stored)}
      />
    </>
  );
  const shown = row?.texts?.find((one) => one.path === text);
  return (
    <ActivityRow
      ref={props.marked ? props.onDrawn : undefined}
      id={`event-${event.id}`}
      time={time}
      at={event.time}
      icon={row?.icon}
      tone={row?.tone ?? "unknown"}
      hue={row?.hue}
      from={props.across ? event.stage : undefined}
      words={
        row?.words ?? [
          { code: event.type },
          { quiet: " · unknown event kind, shown as sent" },
        ]
      }
      actions={actions}
      marked={props.marked}
    >
      {row === undefined && (
        <ActivityText
          label={`What ${event.type} carries`}
          text={unknownText(event)}
        />
      )}
      {row?.quote !== undefined && <ActivityQuote text={row.quote} />}
      {row?.texts !== undefined && row.texts.length > 0 && (
        <ActivityShows>
          {row.texts.map((one) => (
            <ShowButton
              key={one.path}
              text={
                (text === one.path
                  ? one.label.replace("Show", "Hide")
                  : one.label) +
                (one.size === undefined ? "" : ` · ${sizeText(one.size)}`)
              }
              shown={text === one.path}
              onClick={() => setText(text === one.path ? undefined : one.path)}
            />
          ))}
        </ActivityShows>
      )}
      {shown !== undefined && (
        <ShownText key={shown.path} task={task} event={event.id} text={shown} />
      )}
      {stored && <Stored task={task} event={event.id} />}
    </ActivityRow>
  );
}

/** The event an address names: its id, and its place in the log. */
export interface Named {
  readonly id: string;
  readonly seq: number;
}

export function VisitActivity(props: {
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
}) {
  const { factory, task, n, depth, named } = props;
  const saidAll = useSaid("events") === "all";
  const saidKind = useSaid("kind");
  const [all, setAll] = useState(n === undefined || saidAll);
  const [chip, setChip] = useState(
    CHIPS.find(([kind]) => kind === saidKind)?.[0] ?? "all",
  );
  const [runtime, setRuntime] = useState(false);
  const scope: Scope =
    all || n === undefined ? { kind: "task" } : { kind: "visit", n };
  const inVisit = scope.kind === "visit";
  const kinds = inVisit ? kindsAsked(chip, runtime) : [];
  const list = useEvents(
    task,
    scope,
    kinds,
    inVisit ? depth?.total : props.version,
    named?.seq,
  );
  const found =
    named !== undefined && list.events.some((e) => e.id === named.id);
  // An event of the runtime's own steps is hidden until they are shown: the address shows them.
  const passed =
    named !== undefined && (list.done || list.reached >= named.seq);
  useEffect(() => {
    if (inVisit && passed && !found && !list.loading && !list.waiting) {
      if (chip !== "all") setChip("all");
      else if (!runtime) setRuntime(true);
    }
  }, [inVisit, passed, found, list.loading, list.waiting, chip, runtime]);
  // Once, after its row is drawn; nothing else moves.
  const scrolled = useRef(false);
  const drawn = (row: HTMLLIElement | null) => {
    if (row === null || scrolled.current) return;
    scrolled.current = true;
    row.scrollIntoView({ block: "center" });
  };
  const total = inVisit
    ? depth && countAsked(depth.counts, depth.total, chip, runtime)
    : undefined;
  const shown = list.events.length.toLocaleString("en-US");
  const rest =
    total === undefined || total === null
      ? undefined
      : Math.max(0, total - list.events.length);
  return (
    <Activity
      title="Activity"
      count={
        inVisit
          ? depth
            ? `${depth.total.toLocaleString("en-US")} events in this visit`
            : "the events of this visit"
          : "every event of this task"
      }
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
            ...(n === undefined
              ? []
              : [
                  {
                    value: "visit",
                    label: `This visit of ${props.stage ?? "the stage"}`,
                  },
                ]),
            { value: "task", label: "All events of this task" },
          ]}
        />
      }
      chips={
        <ActivityChips
          label="The kinds of event that are listed"
          chips={chipsOf(inVisit ? (depth ?? undefined) : undefined, runtime)}
          value={chip}
          onChange={setChip}
          notBuilt={!inVisit}
        />
      }
      foot={
        list.waiting || list.missing || list.failed ? undefined : (
          <ActivityMore
            text={
              total === undefined || total === null
                ? `Showing ${shown} events`
                : `Showing ${shown} of ${total.toLocaleString("en-US")} events`
            }
            more={
              list.done
                ? undefined
                : rest === undefined
                  ? "Show more"
                  : `Show ${Math.min(rest, 100)} more`
            }
            busy={list.loading}
            onMore={list.more}
          />
        )
      }
    >
      {list.waiting && <ActivityNote text="Loading the events…" />}
      {list.failed && <ActivityNote text="The events cannot be read." />}
      {list.missing && (
        <ActivityNote text="Not available: this server does not list the events of a visit." />
      )}
      {!list.waiting &&
        !list.missing &&
        !list.failed &&
        list.events.length === 0 && (
          <ActivityNote
            text={
              chip === "all"
                ? "No event yet."
                : "No event of this kind in this visit."
            }
          />
        )}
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
