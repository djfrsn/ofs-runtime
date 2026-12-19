/**
 * One event of the timeline: a rail with the symbol of its kind, its body, and beside it the time,
 * a link to itself (`#/task/<id>/e-<event-id>`) and a JSON button that shows the stored event as
 * it is. The row is the target of that link: it carries the id `e-<event-id>` and can take focus.
 */
import { memo, useState } from "react";
import type { EventView } from "../../../../src/ui/web/api-types.ts";
import { useResource } from "../../data/services.tsx";
import { Badge } from "../../kit/badge.tsx";
import { cx } from "../../kit/cx.ts";
import { EventBody } from "./bodies.tsx";
import type { BodyContext } from "./event-parts.tsx";
import { KIND_ICON, type Kind, kindOf } from "./kinds.ts";
import { pretty } from "./payload.ts";
import { rawEventSchema } from "./schema.ts";
import { stamp, timeOfDay } from "./task-format.ts";
import { TimelineIcon } from "./task-icons.tsx";
import { eventFlag } from "./event-flags.ts";

/**
 * A row hides itself while its kind is switched off on the timeline (an attribute of the list),
 * so a chip changes one attribute and never redraws thousands of rows.
 */
const HIDE_WHEN = {
  turn: "in-data-[hide-turn]:hidden",
  check: "in-data-[hide-check]:hidden",
  permission: "in-data-[hide-permission]:hidden",
  edge: "in-data-[hide-edge]:hidden",
  gate: "in-data-[hide-gate]:hidden",
  person: "in-data-[hide-person]:hidden",
  output: "in-data-[hide-output]:hidden",
  commit: "in-data-[hide-commit]:hidden",
  session: "in-data-[hide-session]:hidden",
  error: "in-data-[hide-error]:hidden",
  score: "in-data-[hide-score]:hidden",
  proof: "in-data-[hide-proof]:hidden",
  lifecycle: "in-data-[hide-lifecycle]:hidden",
  runtime: "in-data-[hide-runtime]:hidden",
  other: "in-data-[hide-other]:hidden",
} satisfies { readonly [K in Kind]: string };

/** The address of one event of a task: the page's own hash route, both ids encoded. */
export function eventHref(taskId: string, eventId: string): string {
  return `#/task/${encodeURIComponent(taskId)}/e-${encodeURIComponent(eventId)}`;
}

function RawEvent(props: {
  readonly taskId: string;
  readonly eventId: string;
}) {
  const task = encodeURIComponent(props.taskId);
  const event = encodeURIComponent(props.eventId);
  const raw = useResource(`/api/task/${task}/event/${event}`, rawEventSchema);
  const shown =
    raw.kind === "ready"
      ? pretty(raw.data.event)
      : raw.kind === "failed"
        ? `Could not load: ${raw.message}`
        : "Loading…";
  return (
    <pre
      data-slot="event-raw"
      className="m-0 mt-xs max-h-120 overflow-auto rounded-command frame border-line bg-command px-md py-sm font-mono text-sm whitespace-pre-wrap break-words"
    >
      {shown}
    </pre>
  );
}

function Side(props: {
  readonly taskId: string;
  readonly event: EventView;
  readonly rawOpen: boolean;
  readonly onRaw: () => void;
}) {
  const { event } = props;
  return (
    <div
      data-slot="event-side"
      className="flex flex-none items-center gap-2xs self-start text-sm text-muted max-md:col-start-2 max-md:row-start-2"
    >
      <time
        dateTime={event.time}
        title={`${stamp(event.time)} · #${event.seq}`}
        className="font-mono tabular-nums"
      >
        {timeOfDay(event.time)}
      </time>
      <a
        href={eventHref(props.taskId, event.id)}
        title="Link to this event"
        aria-label={`Link to event ${event.id}`}
        className="focus-ring inline-flex rounded-button p-3xs text-muted hover:text-ink"
      >
        <TimelineIcon name="link" size={12} />
      </a>
      <button
        type="button"
        aria-expanded={props.rawOpen}
        aria-label={`Raw JSON of event ${event.id}`}
        onClick={props.onRaw}
        className="focus-ring inline-flex cursor-pointer items-center gap-3xs rounded-button frame-button border-transparent bg-transparent px-2xs text-sm text-muted hover:bg-surface-alt hover:text-ink"
      >
        <TimelineIcon name="code" size={12} />
        JSON
      </button>
    </div>
  );
}

function EventRowInner(props: {
  readonly event: EventView;
  readonly context: BodyContext;
  readonly target: boolean;
}) {
  const { event, context, target } = props;
  const [rawOpen, setRawOpen] = useState(false);
  const kind = kindOf(event);
  const flag = eventFlag(event);
  return (
    <li
      id={`e-${event.id}`}
      tabIndex={-1}
      data-slot="event"
      data-kind={kind}
      data-flag={flag ?? undefined}
      data-target={target ? "true" : undefined}
      aria-label={`${event.type} at ${stamp(event.time)}`}
      className={cx(
        "grid scroll-mt-24 grid-cols-[auto_minmax(0,1fr)_auto] gap-x-sm frame-t border-line px-md py-xs outline-none first:border-t-0 focus-visible:bg-surface-alt max-md:grid-cols-[auto_minmax(0,1fr)]",
        HIDE_WHEN[kind],
        target && "rule-l border-l-accent bg-accent-tint",
      )}
    >
      <span
        data-slot="event-rail"
        aria-hidden="true"
        className={cx(
          "pt-3xs",
          flag === null ? "text-muted" : "text-accent-ink",
        )}
      >
        <TimelineIcon name={KIND_ICON[kind]} />
      </span>
      <div data-slot="event-body" className="min-w-0">
        {target ? (
          <span className="float-right ml-xs">
            <Badge tone="accent">linked event</Badge>
          </span>
        ) : null}
        <EventBody event={event} context={context} />
        {rawOpen ? (
          <RawEvent taskId={context.taskId} eventId={event.id} />
        ) : null}
      </div>
      <Side
        taskId={context.taskId}
        event={event}
        rawOpen={rawOpen}
        onRaw={() => setRawOpen(!rawOpen)}
      />
    </li>
  );
}

export const EventRow = memo(EventRowInner);
