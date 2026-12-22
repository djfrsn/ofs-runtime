/**
 * What a reader narrows a view by. A filter holds nothing: the component that owns the view gives
 * it the choice, is told of each change, and gives its tables and charts the rows that are left.
 */
import { useId, useState } from "react";
import { type DataState, InPlace, READY } from "./data-state.tsx";
import { numberText } from "./format.ts";
import { StateWord } from "./state-word.tsx";
import "./filter.css";

/** From and to, both included; `null` where there is no bound. */
export interface Range {
  readonly from: number | null;
  readonly to: number | null;
}

interface Common {
  readonly label: string;
  readonly disabled?: boolean;
  readonly state?: DataState;
}

export function ChoiceFilter(
  props: Common & {
    readonly options: readonly {
      readonly id: string;
      readonly label: string;
    }[];
    /** The id of the option chosen; `null` for all of them. */
    readonly value: string | null;
    readonly onChange: (value: string | null) => void;
  },
) {
  const { label, options, value, onChange, state = READY } = props;
  const name = useId();
  const choices = [{ id: null, label: "All" }, ...options];
  const none = state.kind !== "ready" || options.length === 0;
  return (
    <fieldset
      className="ofs-filter"
      disabled={props.disabled}
      aria-busy={state.kind === "loading"}
    >
      <legend>{label}</legend>
      <div className="ofs-filter-row">
        {none ? (
          <InPlace state={state} empty="Nothing to choose from" />
        ) : (
          choices.map((choice) => (
            <label
              key={choice.id ?? ""}
              className="kit-ringed ofs-filter-choice"
              data-chosen={choice.id === value}
            >
              <input
                type="radio"
                className="kit-spoken"
                name={name}
                checked={choice.id === value}
                onChange={() => onChange(choice.id)}
              />
              {choice.label}
            </label>
          ))
        )}
      </div>
    </fieldset>
  );
}

/** What was typed for one bound: a number, `null` for none, or `undefined` when it is neither. */
function boundOf(typed: string): number | null | undefined {
  if (typed.trim() === "") return null;
  const bound = Number(typed);
  return Number.isFinite(bound) ? bound : undefined;
}

interface Typed {
  readonly from: string;
  readonly to: string;
}

/** The range that was typed, or what is wrong with it. */
export function readRange(typed: Typed): Range | string {
  const [from, to] = [boundOf(typed.from), boundOf(typed.to)];
  if (from === undefined) return `"${typed.from}" is not a number`;
  if (to === undefined) return `"${typed.to}" is not a number`;
  if (from !== null && to !== null && from > to)
    return `${numberText(from)} is more than ${numberText(to)}`;
  return { from, to };
}

const writtenOf = ({ from, to }: Range): Typed => ({
  from: from === null ? "" : String(from),
  to: to === null ? "" : String(to),
});

const problemOf = (typed: Typed): string | undefined => {
  const read = readRange(typed);
  return read instanceof Object ? undefined : read;
};

/** The range the view still uses while the fields hold none. */
function usedText({ from, to }: Range): string {
  if (from !== null && to !== null)
    return `${numberText(from)} to ${numberText(to)}`;
  if (from !== null) return `from ${numberText(from)}`;
  return to === null ? "no bounds" : `up to ${numberText(to)}`;
}

/**
 * Every change that is a range is told at once. One that is not changes nothing, and is said with
 * the range that still holds, which is then not the one in the fields.
 */
export function RangeFilter(
  props: Common & {
    readonly unit?: string;
    readonly value: Range;
    readonly onChange: (value: Range) => void;
  },
) {
  const { label, unit, value, onChange, state = READY } = props;
  const id = useId();
  /** What is being typed, which may be no range yet; `null` when the fields show the value. */
  const [draft, setDraft] = useState<Typed | null>(null);
  const typed = draft ?? writtenOf(value);
  const problem = problemOf(typed);
  const used = draft === null ? "" : `. Still used: ${usedText(value)}`;
  const type = (next: Typed) => {
    setDraft(next);
    const read = readRange(next);
    if (read instanceof Object) onChange(read);
  };
  const none = state.kind !== "ready";
  return (
    <fieldset
      className="ofs-filter"
      disabled={props.disabled}
      aria-busy={state.kind === "loading"}
    >
      <legend>{unit === undefined ? label : `${label} (${unit})`}</legend>
      <div className="ofs-filter-row">
        {none ? (
          <InPlace state={state} empty="" />
        ) : (
          (["from", "to"] as const).map((bound) => (
            <label key={bound} className="ofs-filter-bound">
              {bound}
              <input
                type="text"
                className="kit-input"
                inputMode="decimal"
                autoComplete="off"
                value={typed[bound]}
                aria-invalid={problem !== undefined}
                aria-describedby={id}
                onChange={(event) =>
                  type({ ...typed, [bound]: event.currentTarget.value })
                }
                onKeyDown={(event) => {
                  // Back to the range that holds.
                  if (event.key === "Escape") setDraft(null);
                }}
                onBlur={() => {
                  if (problem === undefined) setDraft(null);
                }}
              />
            </label>
          ))
        )}
        <span id={id} role="status" className="ofs-filter-problem">
          {!none && problem !== undefined && (
            <StateWord tone="bad" word={`Not used: ${problem}${used}`} />
          )}
        </span>
      </div>
    </fieldset>
  );
}
