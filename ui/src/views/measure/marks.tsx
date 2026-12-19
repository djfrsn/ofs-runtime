/**
 * The marks of the Measure view: the outcome of a trial and the state of a scorer, each a symbol
 * and a word, so neither relies on colour. A trial that did not run (a filter, a setup error, a
 * provider that refused) is "not run", never a failure: nothing was measured.
 *
 * Symbols: a disc with a tick (pass), a square with a cross (fail), a dashed ring (not run), a
 * diamond outline (any other outcome the report names), a ring with a tick (validated), a triangle
 * with a bar (unvalidated). They are drawn in `currentColor` and hidden from a screen reader,
 * because the word beside each says the same.
 */
import type { ReactNode } from "react";
import { Badge } from "../../kit/badge.tsx";
import { cx } from "../../kit/cx.ts";

export type OutcomeKind = "pass" | "fail" | "not-run" | "other";

const LINE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const KNOCK = "stroke-surface";

function Glyph(props: { readonly name: string; readonly children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={14}
      height={14}
      aria-hidden="true"
      focusable="false"
      data-slot="icon"
      data-icon={props.name}
      className="inline-block flex-none align-middle"
    >
      {props.children}
    </svg>
  );
}

function outcomeSymbol(kind: OutcomeKind): ReactNode {
  switch (kind) {
    case "pass":
      return (
        <>
          <circle cx={8} cy={8} r={6} fill="currentColor" />
          <path
            d="M5.2 8.2 7.1 10 10.9 6"
            fill="none"
            className={KNOCK}
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );
    case "fail":
      return (
        <>
          <rect
            x={2.2}
            y={2.2}
            width={11.6}
            height={11.6}
            rx={2}
            fill="currentColor"
          />
          <path
            d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8"
            className={KNOCK}
            strokeWidth={1.7}
            strokeLinecap="round"
          />
        </>
      );
    case "not-run":
      return (
        <circle cx={8} cy={8} r={5.2} {...LINE} strokeDasharray="2.2 2.2" />
      );
    case "other":
      return <path d="M8 2.2 13.8 8 8 13.8 2.2 8Z" {...LINE} />;
  }
}

/** What kind of mark a trial gets: "not run" when nothing was measured, whatever its outcome. */
export function outcomeKind(ran: boolean, outcome: string): OutcomeKind {
  if (!ran) return "not-run";
  if (outcome === "pass") return "pass";
  if (outcome === "fail") return "fail";
  return "other";
}

/** An outcome: its symbol and its word ("pass", "fail", "not run", or the report's own word). */
export function OutcomeMark(props: {
  readonly kind: OutcomeKind;
  readonly word: string;
}) {
  return (
    <span
      data-slot="outcome"
      data-outcome={props.kind}
      className={cx(
        "inline-flex items-center gap-2xs font-semibold",
        props.kind === "not-run" ? "text-muted" : "text-ink",
      )}
    >
      <Glyph name={`outcome-${props.kind}`}>{outcomeSymbol(props.kind)}</Glyph>
      <span data-slot="outcome-word">{props.word}</span>
    </span>
  );
}

/** A scorer's state, and the state every score it made carries: validated or unvalidated. */
export function ValidationBadge(props: { readonly validated: boolean }) {
  const validated = props.validated;
  return (
    <span data-slot="validation" data-validated={validated ? "true" : "false"}>
      <Badge tone={validated ? "neutral" : "outline"}>
        <Glyph name={validated ? "validated" : "unvalidated"}>
          {validated ? (
            <>
              <circle cx={8} cy={8} r={5.6} {...LINE} />
              <path d="M5.4 8.2 7.2 10 10.6 6.2" {...LINE} />
            </>
          ) : (
            <>
              <path d="M8 2.2 14 13.2H2Z" {...LINE} />
              <path d="M8 6.6v3M8 11.3v.1" {...LINE} />
            </>
          )}
        </Glyph>
        {validated ? "validated" : "unvalidated"}
      </Badge>
    </span>
  );
}
