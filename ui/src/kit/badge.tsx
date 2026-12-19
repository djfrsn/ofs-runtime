/**
 * Badges. A status badge is a status's symbol and its label, so it never relies on colour: the
 * symbol differs for every status and the label says it in words. A count badge always says
 * what it counts (in its tooltip and in text a screen reader reads), so no number stands alone.
 */
import type { ReactNode } from "react";
import type { TaskStatus } from "../../../src/ui/server/api-types.ts";
import { retryDueNote, statusLabel, statusMeaning } from "../format.ts";
import { cx } from "./cx.ts";
import { Icon, type IconName, StatusIcon } from "./icons.tsx";
import { VisuallyHidden } from "./text.tsx";

export type BadgeTone = "neutral" | "accent" | "outline";

const TONE = {
  neutral: "border-line bg-surface-alt text-ink-2",
  accent: "border-accent-line bg-accent-tint text-accent-ink",
  outline: "border-line-strong bg-surface text-ink",
} satisfies { readonly [T in BadgeTone]: string };

/**
 * A short word in a frame: "gate", "read-only", a permitted answer. `slot` names it for a theme
 * when it is a badge of a kind of its own (`badge` by default).
 */
export function Badge(props: {
  readonly tone?: BadgeTone;
  readonly slot?: string;
  readonly icon?: IconName;
  /** An icon drawn by the view (or a kit icon under another `data-icon`); wins over `icon`. */
  readonly iconNode?: ReactNode;
  readonly mono?: boolean;
  readonly title?: string;
  readonly children: ReactNode;
}) {
  const tone = props.tone ?? "neutral";
  return (
    <span
      data-slot={props.slot ?? "badge"}
      data-tone={tone}
      data-verbatim={props.mono === true ? "true" : undefined}
      title={props.title}
      className={cx(
        "badge-case inline-flex items-center gap-2xs whitespace-nowrap rounded-badge frame-badge p-badge text-badge",
        TONE[tone],
        props.mono === true && "verbatim font-mono",
      )}
    >
      {props.iconNode ??
        (props.icon === undefined ? null : (
          <Icon name={props.icon} size={12} />
        ))}
      {props.children}
    </span>
  );
}

/**
 * A number and what it counts: "3" beside a heading, read as "3 open gates". The badge is the
 * positioned box of its hidden words, so they can never stick out of a scrolling container.
 */
export function CountBadge(props: {
  readonly count: number;
  readonly what: string;
}) {
  return (
    <span
      data-slot="count-badge"
      title={`${props.count} ${props.what}`}
      className="badge-case relative inline-block min-w-5 rounded-badge frame-badge border-line bg-surface-alt p-badge text-center text-xs font-semibold text-ink-2"
    >
      {props.count}
      <VisuallyHidden> {props.what}</VisuallyHidden>
    </span>
  );
}

const NO_RUNTIME_NOTE = "no runtime process";
const NO_RUNTIME_MEANING =
  "no runtime process is alive, so nothing is working on this task; start one with ofs start";

/**
 * A status's label with what the row adds to it: that no runtime process is alive, or when the
 * next run of a waiting command stage is due. At most one note; a stale task is the louder of
 * the two, and no status is ever both.
 */
function statusWithNote(
  status: TaskStatus,
  notes: { readonly stale: boolean; readonly due: string },
): string {
  const note = notes.stale ? NO_RUNTIME_NOTE : notes.due;
  return note === "" ? statusLabel(status) : `${statusLabel(status)} · ${note}`;
}

/**
 * A task's status: its symbol and label, with what it means in the tooltip (or beside it, with
 * `meaning`). `stale` marks a `running` task no runtime process is running. `retryDueAt` is when
 * the next run of a `waiting_retry` task's command stage is due, which the label then says.
 * `wrap` lets a long label wrap (in a narrow table cell) instead of running past its box.
 */
export function StatusBadge(props: {
  readonly status: TaskStatus;
  readonly meaning?: boolean;
  readonly stale?: boolean;
  readonly retryDueAt?: string | undefined;
  readonly wrap?: boolean;
}) {
  const stale = props.stale === true;
  const wrap = props.wrap === true;
  const meaning = stale
    ? `${statusMeaning(props.status)} — ${NO_RUNTIME_MEANING}`
    : statusMeaning(props.status);
  const label = statusWithNote(props.status, {
    stale,
    // Only a task that waits has a due time to say; for every other status the row may still
    // hold the one of a wait it has left behind.
    due: props.status === "waiting_retry" ? retryDueNote(props.retryDueAt) : "",
  });
  const needsPerson = props.status === "waiting_gate" || stale;
  const quiet = props.status === "queued" || props.status === "cancelled";
  const badge = (
    <span
      data-slot="status-badge"
      data-status={props.status}
      data-stale={stale ? "true" : undefined}
      data-wrap={wrap ? "true" : undefined}
      title={meaning}
      className={cx(
        "inline-flex gap-2xs rounded-status frame-status border-line bg-status p-status font-medium",
        wrap ? "max-w-full items-start" : "items-center whitespace-nowrap",
        needsPerson ? "text-accent-ink" : quiet ? "text-muted" : "text-ink-2",
      )}
    >
      <span
        data-slot="status-icon"
        className={
          cx(wrap && "mt-3xs flex-none", needsPerson && "text-accent") ||
          undefined
        }
      >
        <StatusIcon status={props.status} />
      </span>
      <span data-slot="status-label" className={wrap ? "min-w-0" : undefined}>
        {label}
      </span>
    </span>
  );
  if (props.meaning !== true) return badge;
  return (
    <span className="inline-flex flex-wrap items-baseline gap-sm">
      {badge}
      <span data-slot="status-meaning" className="font-normal text-muted">
        {meaning}
      </span>
    </span>
  );
}
