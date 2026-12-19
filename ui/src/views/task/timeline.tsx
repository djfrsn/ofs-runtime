/**
 * The timeline: the task's events grouped by stage visit, with chips that show or hide each kind
 * (runtime bookkeeping hidden at first). A long log is drawn a chunk at a time, so the first
 * events show at once and the page answers while the rest are drawn; a group off screen is not
 * laid out until it is near. A chip changes one attribute of the list, never the rows.
 */
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import type { EventView } from "../../../../src/ui/web/api-types.ts";
import { plural } from "../../format.ts";
import { CountBadge } from "../../kit/badge.tsx";
import { cx } from "../../kit/cx.ts";
import { SectionTitle } from "../../kit/text.tsx";
import type { BodyContext } from "./event-parts.tsx";
import { EventRow } from "./event-row.tsx";
import { type Group, groupEvents } from "./groups.ts";
import { type Kind, KINDS, kindOf } from "./kinds.ts";
import { TimelineIcon } from "./task-icons.tsx";
import { timeOfDay } from "./task-format.ts";
import { useReveal } from "./use-reveal.ts";

/** Events drawn per step while a long log is drawn. */
const CHUNK = 250;

const INITIALLY_HIDDEN: ReadonlySet<Kind> = new Set(
  KINDS.filter((chip) => chip.hidden).map((chip) => chip.kind),
);

function GroupHead(props: { readonly group: Group }) {
  const { group } = props;
  if (group.kind === "task" || group.kind === "scoring") {
    return (
      <span className="flex flex-wrap items-baseline gap-x-sm">
        <span className="font-semibold">
          {group.kind === "task" ? "Task" : "Scoring"}
        </span>
        <span className="text-sm text-muted">
          {group.kind === "task"
            ? "created, before the first stage"
            : "judges after the run; they do not change the task"}
        </span>
      </span>
    );
  }
  const rework = (group.visit ?? 1) > 1;
  const who = [group.worker, group.mode === "child" ? "child run" : undefined]
    .filter((part) => part !== undefined)
    .join(" · ");
  return (
    <span className="flex flex-wrap items-baseline gap-x-sm">
      <span className="font-mono font-semibold">{group.stage ?? "?"}</span>
      <span
        className={cx(
          "inline-flex items-center gap-3xs text-sm",
          rework ? "font-semibold text-accent-ink" : "text-muted",
        )}
      >
        visit {group.visit ?? "?"}
        {rework ? (
          <>
            {" · "}
            <TimelineIcon name="kickback" size={11} /> rework
          </>
        ) : null}
      </span>
      <span className="text-sm text-muted">{who}</span>
    </span>
  );
}

const GroupSection = memo(function GroupSection(props: {
  readonly group: Group;
  readonly events: readonly EventView[];
  readonly context: BodyContext;
  readonly target: string | null;
}) {
  const { group, events } = props;
  const span = `${timeOfDay(events[0]?.time)}–${timeOfDay(events.at(-1)?.time)} · ${plural(events.length, "event")}`;
  return (
    <section
      data-slot="event-group"
      data-group={group.kind}
      aria-label={
        group.kind === "stage"
          ? `Stage ${group.stage ?? "?"}, visit ${group.visit ?? "?"}`
          : group.kind === "task"
            ? "Task"
            : "Scoring"
      }
      className="rounded-card frame-card border-card-line bg-card [contain-intrinsic-size:auto_400px] [content-visibility:auto]"
    >
      <div
        data-slot="event-group-bar"
        className="sticky top-header z-1 flex flex-wrap items-center justify-between gap-x-md gap-y-3xs rounded-t-card frame-b border-line bg-surface-alt px-md py-2xs"
      >
        <GroupHead group={group} />
        <span className="font-mono text-sm text-muted">{span}</span>
      </div>
      <ol className="m-0 list-none p-0">
        {events.map((event) => (
          <EventRow
            key={event.id}
            event={event}
            context={props.context}
            target={props.target === `e-${event.id}`}
          />
        ))}
      </ol>
    </section>
  );
});

function Chips(props: {
  readonly counts: ReadonlyMap<Kind, number>;
  readonly hidden: ReadonlySet<Kind>;
  readonly onToggle: (kind: Kind) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Show events of these kinds"
      data-slot="kind-chips"
      className="flex flex-wrap gap-2xs"
    >
      {KINDS.map((chip) => {
        const shown = !props.hidden.has(chip.kind);
        const count = props.counts.get(chip.kind) ?? 0;
        return (
          <button
            key={chip.kind}
            type="button"
            aria-pressed={shown}
            data-slot="kind-chip"
            data-kind={chip.kind}
            data-empty={count === 0 ? "true" : undefined}
            onClick={() => props.onToggle(chip.kind)}
            className={cx(
              "focus-ring inline-flex cursor-pointer items-center gap-2xs rounded-badge frame-badge px-xs py-3xs text-sm",
              shown
                ? "border-line-strong bg-surface text-ink"
                : "border-line border-dashed bg-transparent text-muted line-through",
              count === 0 && "text-faint",
            )}
          >
            <TimelineIcon name={chip.icon} size={12} />
            <span>{chip.label}</span>
            <span className="font-mono text-xs tabular-nums">{count}</span>
          </button>
        );
      })}
    </div>
  );
}

/** How many of the events are drawn: a chunk more on each step, until all are. */
function useDrawn(total: number): number {
  const [drawn, setDrawn] = useState(Math.min(total, CHUNK));
  useEffect(() => {
    if (drawn >= total) return;
    const timer = setTimeout(() => setDrawn(Math.min(total, drawn + CHUNK)), 0);
    return () => clearTimeout(timer);
  }, [drawn, total]);
  return Math.min(drawn, total);
}

function hideAttributes(hidden: ReadonlySet<Kind>): Map<string, string> {
  return new Map([...hidden].map((kind) => [`data-hide-${kind}`, "true"]));
}

export function Timeline(props: {
  readonly events: readonly EventView[];
  readonly context: BodyContext;
  /** The event the address names, with its `e-` (`e-e-…`), or null. */
  readonly target: string | null;
}) {
  const { events, context, target } = props;
  const [hidden, setHidden] = useState<ReadonlySet<Kind>>(INITIALLY_HIDDEN);
  const drawn = useDrawn(events.length);
  const groups = useMemo(
    () => groupEvents(events.slice(0, drawn)),
    [events, drawn],
  );
  const counts = useMemo(() => {
    const byKind = new Map<Kind, number>();
    for (const event of events) {
      const kind = kindOf(event);
      byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
    }
    return byKind;
  }, [events]);
  const show = useCallback(
    (kind: Kind) =>
      setHidden((before) => new Set([...before].filter((k) => k !== kind))),
    [],
  );
  useReveal(target, drawn, hidden, show);
  const toggle = (kind: Kind) =>
    setHidden((before) => {
      const next = new Set(before);
      if (!next.delete(kind)) next.add(kind);
      return next;
    });
  return (
    <section aria-labelledby="timeline-title" data-slot="timeline">
      <div className="mt-xl mb-sm flex flex-wrap items-center justify-between gap-sm">
        <SectionTitle id="timeline-title">
          Timeline
          <CountBadge count={events.length} what="events" />
        </SectionTitle>
        <Chips counts={counts} hidden={hidden} onToggle={toggle} />
      </div>
      <div
        data-slot="event-groups"
        className="flex flex-col gap-md"
        {...Object.fromEntries(hideAttributes(hidden))}
      >
        {groups.map((group) => (
          <GroupSection
            key={group.key}
            group={group}
            events={group.events}
            context={context}
            target={target}
          />
        ))}
      </div>
    </section>
  );
}
