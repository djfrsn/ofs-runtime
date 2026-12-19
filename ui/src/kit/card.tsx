/**
 * Card: one framed thing (a factory, a gate). Panel: a region that holds cards, under a heading.
 * A card or panel in the `attention` tone is one that needs a person: the only place the accent
 * colour frames anything. Both take an `id`, a `tabIndex` (for a view that moves focus to one),
 * and `aria-*` and `data-*` attributes for their outer element.
 */
import type { ReactNode } from "react";
import type { PassThrough } from "./attributes.ts";
import { cx } from "./cx.ts";

export type Tone = "plain" | "attention";

type FrameProps = PassThrough & {
  readonly labelledBy: string;
  readonly tone?: Tone;
  readonly id?: string;
  readonly tabIndex?: number;
  readonly children: ReactNode;
};

export function Card(props: FrameProps) {
  const { labelledBy, tone, children, ...rest } = props;
  const attention = tone === "attention";
  return (
    <article
      {...rest}
      aria-labelledby={labelledBy}
      data-slot="card"
      data-tone={tone ?? "plain"}
      className={cx(
        "focus-ring min-w-0 rounded-card frame-card bg-card p-card shadow-elevated",
        attention
          ? "rule-l border-accent-line border-l-accent"
          : "border-card-line",
      )}
    >
      {children}
    </article>
  );
}

/** The top line of a card: its title on the left, anything else on the right. */
export function CardHeader(props: { readonly children: ReactNode }) {
  return (
    <header
      className="flex flex-wrap items-baseline justify-between gap-sm"
      data-slot="card-header"
    >
      {props.children}
    </header>
  );
}

/** A card's title; `verbatim` when it is a name from the data, which no theme transforms. */
export function CardTitle(props: {
  readonly id: string;
  readonly verbatim?: boolean;
  readonly children: ReactNode;
}) {
  const verbatim = props.verbatim === true;
  return (
    <h3
      id={props.id}
      className={cx("m-0 text-card-title", verbatim && "verbatim")}
      data-slot="card-title"
      data-verbatim={verbatim ? "true" : undefined}
    >
      {props.children}
    </h3>
  );
}

/** The bottom line of a card: small facts side by side. */
export function CardFooter(props: { readonly children: ReactNode }) {
  return (
    <div
      className="mt-sm flex flex-wrap items-baseline gap-lg text-sm"
      data-slot="card-footer"
    >
      {props.children}
    </div>
  );
}

/** A region of a view with its own heading, framed; `attention` when it holds what needs a person. */
export function Panel(props: FrameProps) {
  const { labelledBy, tone, children, ...rest } = props;
  const attention = tone === "attention";
  return (
    <section
      {...rest}
      aria-labelledby={labelledBy}
      data-slot="panel"
      data-tone={tone ?? "plain"}
      className={cx(
        "focus-ring mt-sm rounded-panel frame p-panel [&>[data-slot=section-title]:first-child]:mt-md",
        attention
          ? "border-accent-line bg-accent-tint"
          : "border-line bg-surface",
      )}
    >
      {children}
    </section>
  );
}
