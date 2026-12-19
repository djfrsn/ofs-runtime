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

/**
 * Text from the data that no theme may transform: an id, a command, a path, a name. A theme that
 * sets headings or badges in capitals would turn `t-2s5u97` into `T-2S5U97`, which names nothing;
 * inside `Verbatim` the text keeps its case (`data-verbatim`, and a rule that outranks a theme's).
 * Use it for the data inside a title of words: `Task <Verbatim>{id}</Verbatim>`. A section title
 * lays its children out side by side, so keep the words and their verbatim parts in one span.
 */
export function Verbatim(props: { readonly children: ReactNode }) {
  return (
    <span className="verbatim" data-verbatim="true">
      {props.children}
    </span>
  );
}

/**
 * The title of a view. One per view. `verbatim` when the whole title is data (a name, an id);
 * otherwise wrap the data in it in `Verbatim`.
 */
export function ViewTitle(props: {
  readonly verbatim?: boolean;
  readonly children: ReactNode;
}) {
  const verbatim = props.verbatim === true;
  return (
    <h1
      className={cx("m-0 text-xl", verbatim && "verbatim")}
      data-slot="view-title"
      data-verbatim={verbatim ? "true" : undefined}
    >
      {props.children}
    </h1>
  );
}

type SectionLevel = 2 | 3 | 4;

const SECTION_TAG = { 2: "h2", 3: "h3", 4: "h4" } satisfies {
  readonly [L in SectionLevel]: "h2" | "h3" | "h4";
};

const SECTION_BASE =
  "m-0 mt-xl mb-sm flex flex-wrap items-center gap-sm text-md";

const SECTION_CLASS = {
  2: SECTION_BASE,
  3: cx(SECTION_BASE, "mt-lg text-base text-ink-2"),
  4: "heading-case m-0 mt-md mb-xs flex flex-wrap items-center gap-xs font-heading text-sm font-semibold tracking-tight text-ink-2",
} satisfies { readonly [L in SectionLevel]: string };

/** The small-capitals look of a part's label inside a panel ("Transitions", "Checks"). */
const EYEBROW =
  "m-0 mt-md mb-xs flex flex-wrap items-center gap-xs text-sm font-semibold tracking-wide text-muted uppercase";

/**
 * A section's heading, with room beside it for a count and a link. Level 2 heads a section of a
 * view, 3 a part of it, 4 a part inside that (under a card's or a panel's own heading). `eyebrow`
 * draws it as a small label in capitals instead. `slot` names it for a theme when it is a heading
 * of a kind of its own; it is `section-title` by default (`subsection-title` at level 4, which a
 * theme's section mark does not reach).
 */
export function SectionTitle(props: {
  readonly id?: string;
  readonly level?: SectionLevel;
  readonly eyebrow?: boolean;
  readonly slot?: string;
  /** The whole title is data (a name, an id): no theme transforms it. */
  readonly verbatim?: boolean;
  readonly children: ReactNode;
}) {
  const level = props.level ?? 2;
  const verbatim = props.verbatim === true;
  const Tag = SECTION_TAG[level];
  const slot = level === 4 ? "subsection-title" : "section-title";
  return (
    <Tag
      id={props.id}
      className={cx(
        props.eyebrow === true ? EYEBROW : SECTION_CLASS[level],
        verbatim && "verbatim",
      )}
      data-slot={props.slot ?? slot}
      data-verbatim={verbatim ? "true" : undefined}
    >
      {props.children}
    </Tag>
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
