/**
 * Small text parts every view uses: a visually hidden text, a section heading, a block of
 * preformatted text, a disclosure, and a note with an icon. All text is given as React children
 * and written as text.
 */
import type { ReactNode } from "react";
import { cx } from "./cx.ts";
import { Icon, type IconName } from "./icons.tsx";

/** Text a screen reader reads and the eye does not see: what a bare number counts, say. */
export function VisuallyHidden(props: { readonly children: ReactNode }) {
  return (
    <span className="sr-only" data-slot="visually-hidden">
      {props.children}
    </span>
  );
}

/** The title of a view. One per view. */
export function ViewTitle(props: { readonly children: ReactNode }) {
  return (
    <h1 className="m-0 text-xl" data-slot="view-title">
      {props.children}
    </h1>
  );
}

/** A section's heading, with room beside it for a count and a link. */
export function SectionTitle(props: {
  readonly id: string;
  readonly level?: 2 | 3;
  readonly children: ReactNode;
}) {
  const className =
    "m-0 mt-xl mb-sm flex flex-wrap items-center gap-sm text-md";
  return props.level === 3 ? (
    <h3
      id={props.id}
      className={cx(className, "mt-lg text-base text-ink-2")}
      data-slot="section-title"
    >
      {props.children}
    </h3>
  ) : (
    <h2 id={props.id} className={className} data-slot="section-title">
      {props.children}
    </h2>
  );
}

export type TextBlockHeight = "short" | "medium" | "tall" | "none";

const BLOCK_HEIGHT = {
  short: "max-h-(--ofs-text-block-height-short)",
  medium: "max-h-(--ofs-text-block-height)",
  tall: "max-h-(--ofs-text-block-height-tall)",
  none: "max-h-none",
} satisfies { readonly [H in TextBlockHeight]: string };

/**
 * Text kept as it was written (line breaks and all), scrolling when long. `mono` sets it in the
 * code face (a log, JSON, a list of commands). `height` is how tall it may grow before it scrolls
 * (`medium` by default; `none` never scrolls). Given a `label`, a block that can scroll is a named
 * group that takes the focus, so the keyboard can reach it and scroll it.
 */
export function TextBlock(props: {
  readonly children: string;
  readonly mono?: boolean;
  readonly height?: TextBlockHeight;
  readonly label?: string;
}) {
  const height = props.height ?? "medium";
  const focusable = props.label !== undefined && height !== "none";
  return (
    <pre
      tabIndex={focusable ? 0 : undefined}
      role={focusable ? "group" : undefined}
      aria-label={focusable ? props.label : undefined}
      data-mono={props.mono === true ? "true" : undefined}
      className={cx(
        "focus-ring m-0 mt-xs overflow-auto whitespace-pre-wrap break-words rounded-command frame border-line bg-command px-md py-sm text-sm leading-normal",
        BLOCK_HEIGHT[height],
        props.mono === true ? "font-mono" : "font-sans",
      )}
      data-slot="text-block"
    >
      {props.children}
    </pre>
  );
}

/**
 * A summary that opens on what it hides; the browser's own `details`, so the keyboard works.
 * `open` starts it open; `onToggle` tells a view that remembers the choice. `slot` names it for a
 * theme when it is a disclosure of a kind of its own (`disclosure` by default); its summary is
 * always `disclosure-summary`.
 */
export function Disclosure(props: {
  readonly summary: ReactNode;
  readonly open?: boolean;
  readonly onToggle?: (open: boolean) => void;
  readonly slot?: string;
  readonly children: ReactNode;
}) {
  const { onToggle } = props;
  return (
    <details
      open={props.open}
      onToggle={
        onToggle === undefined
          ? undefined
          : (event) => onToggle(event.currentTarget.open)
      }
      className="mt-sm"
      data-slot={props.slot ?? "disclosure"}
    >
      <summary
        className="focus-ring w-fit cursor-pointer text-sm text-ink-2"
        data-slot="disclosure-summary"
      >
        {props.summary}
      </summary>
      {props.children}
    </details>
  );
}

/** A quiet line with an icon: "Only a person answers a gate, in their own terminal." */
export function Note(props: {
  readonly icon: IconName;
  readonly children: ReactNode;
}) {
  return (
    <p
      className="m-0 mt-sm flex items-center gap-xs text-sm text-muted"
      data-slot="note"
    >
      <Icon name={props.icon} />
      <span>{props.children}</span>
    </p>
  );
}
