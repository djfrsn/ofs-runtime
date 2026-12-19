/**
 * The marks of the Measure view: the outcome of a trial and the state of a scorer, each a symbol
 * and a word (the kit's `StateMark`), so neither relies on colour. A trial that did not run (a
 * filter, a setup error, a provider that refused) is "not run", never a failure: nothing was
 * measured.
 *
 * Symbols: a disc with a tick (pass), a square with a cross (fail), a dashed ring (not run), a
 * diamond outline (any other outcome the report names), a ring with a tick (validated), a triangle
 * with a bar (unvalidated).
 */
import type { StateSymbolName } from "../../kit/icon-states.tsx";
import { StateMark } from "../../kit/state-mark.tsx";

export type OutcomeKind = "pass" | "fail" | "not-run" | "other";

const OUTCOME_SYMBOL = {
  pass: "disc-tick",
  fail: "square-cross",
  "not-run": "ring-dashed",
  other: "diamond-outline",
} satisfies { readonly [K in OutcomeKind]: StateSymbolName };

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
  const { kind } = props;
  return (
    <StateMark
      symbol={OUTCOME_SYMBOL[kind]}
      word={props.word}
      meaning={`outcome-${kind}`}
      emphasis={kind === "not-run" ? "quiet" : "plain"}
      strong
      slot="outcome"
      wordSlot="outcome-word"
      data-outcome={kind}
    />
  );
}

/** A scorer's state, and the state every score it made carries: validated or unvalidated. */
export function ValidationBadge(props: { readonly validated: boolean }) {
  const word = props.validated ? "validated" : "unvalidated";
  return (
    <StateMark
      symbol={props.validated ? "ring-tick" : "triangle-bar"}
      word={word}
      meaning={word}
      frame="badge"
      tone={props.validated ? "neutral" : "outline"}
      slot="validation"
      data-validated={props.validated ? "true" : "false"}
    />
  );
}
