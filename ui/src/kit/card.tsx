/**
 * Card: one framed thing (a factory, a gate). Panel: a region that holds cards, under a heading.
 * A card or panel in the `attention` tone is one that needs a person: the only place the accent
 * colour frames anything.
 */
import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export type Tone = "plain" | "attention";

export function Card(props: {
  readonly labelledBy: string;
  readonly tone?: Tone;
  readonly children: ReactNode;
}) {
  const attention = props.tone === "attention";
  return (
    <article
      aria-labelledby={props.labelledBy}
      data-slot="card"
      data-tone={props.tone ?? "plain"}
      className={cx(
        "min-w-0 rounded-card frame-card bg-card p-card shadow-elevated",
        attention
          ? "rule-l border-accent-line border-l-accent"
          : "border-card-line",
      )}
    >
      {props.children}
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

export function CardTitle(props: {
  readonly id: string;
  readonly children: ReactNode;
}) {
  return (
    <h3 id={props.id} className="m-0 text-card-title" data-slot="card-title">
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
export function Panel(props: {
  readonly labelledBy: string;
  readonly tone?: Tone;
  readonly children: ReactNode;
}) {
  const attention = props.tone === "attention";
  return (
    <section
      aria-labelledby={props.labelledBy}
      data-slot="panel"
      data-tone={props.tone ?? "plain"}
      className={cx(
        "mt-sm rounded-panel frame p-panel [&>[data-slot=section-title]:first-child]:mt-md",
        attention
          ? "border-accent-line bg-accent-tint"
          : "border-line bg-surface",
      )}
    >
      {props.children}
    </section>
  );
}
