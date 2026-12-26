/**
 * The parts of a form that plans a run of many trials, as the design's board has it: rows to take
 * or leave, a count with a step down and a step up, a card with what the plan comes to,
 * and one with what starts it.
 */
import { ModelWords } from "./agent-mark.tsx";
import { type ReactNode, useId } from "react";
import { Icon } from "./icon.tsx";
import { StatusPill } from "./pill.tsx";
import "./choice.css";
import "./run-plan.css";

export interface PlanItem {
  readonly value: string;
  readonly label: string;
  /** A quiet line under the label. */
  readonly detail?: string | undefined;
  /** At the row's end, in the face of identifiers: where it is from. */
  readonly end?: string | undefined;
  /** Why it cannot be taken: its box is off, and this stands under its words. */
  readonly off?: string | undefined;
}

/** What is to be done about a row that cannot be taken. */
const OFF = "Check this task";

/**
 * One row for each item, with a box that takes it into the plan. The rows are siblings, so that a
 * section of rows draws a line between them.
 */
export const PlanRows = (props: {
  readonly items: readonly PlanItem[];
  readonly chosen: ReadonlySet<string>;
  readonly onToggle: (value: string) => void;
}) =>
  props.items.map((item) => (
    <label
      key={item.value}
      className="ofs-plan-row"
      data-off={item.off === undefined ? undefined : true}
    >
      <input
        type="checkbox"
        className="kit-check"
        checked={item.off === undefined && props.chosen.has(item.value)}
        disabled={item.off !== undefined}
        onChange={() => props.onToggle(item.value)}
      />
      <span className="ofs-plan-words">
        {item.label}
        {item.detail !== undefined && (
          <span className="ofs-plan-detail">
            <ModelWords text={item.detail} />
          </span>
        )}
        {item.off !== undefined && (
          <span className="ofs-plan-detail">{item.off}</span>
        )}
      </span>
      {item.off !== undefined && <StatusPill state="warn" word={OFF} bare />}
      {item.end !== undefined && (
        <span className="ofs-plan-end">{item.end}</span>
      )}
    </label>
  ));

/** A row at the end of the rows that is no item: a control for all of them. */
export const PlanFoot = (props: { readonly children: ReactNode }) => (
  <div className="ofs-plan-foot">{props.children}</div>
);

/** A whole number between two bounds, changed a step at a time. */
export function Stepper(props: {
  /** What is counted: the accessible name of the group. */
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly onChange: (value: number) => void;
}) {
  const { label, value, min, max, onChange } = props;
  return (
    <div className="ofs-plan-stepper" role="group" aria-label={label}>
      <button
        type="button"
        className="ofs-plan-step"
        aria-label={`One less: ${label}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        <Icon name="less" size="small" />
      </button>
      <output className="ofs-plan-count" aria-live="polite">
        {value}
      </output>
      <button
        type="button"
        className="ofs-plan-step"
        aria-label={`One more: ${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Icon name="add" size="small" />
      </button>
    </div>
  );
}

export interface PlanLine {
  readonly label: string;
  /** The label is an identifier: the name of a configuration. */
  readonly mono?: boolean;
  /** A quiet line under the label: what the value is worked out from. */
  readonly detail?: string;
  readonly value: string;
}

/** What the plan comes to: its cost first, then line by line what that is made of. */
export function Estimate(props: {
  readonly title: string;
  /** What the card is read for, and what it is from. */
  readonly figure: { readonly value: string; readonly from: string };
  readonly lines: readonly PlanLine[];
  /** How the figures are to be read. */
  readonly note?: string | undefined;
}) {
  const { title, figure, lines, note } = props;
  const id = useId();
  return (
    <div
      className="kit-box ofs-plan-estimate"
      role="group"
      aria-labelledby={id}
    >
      <h2 id={id} className="ofs-plan-title">
        {title}
      </h2>
      <p className="ofs-plan-figure">
        <strong>{figure.value}</strong>
        {figure.from}
      </p>
      <dl className="ofs-plan-lines">
        {lines.map(({ label, mono, detail, value }) => (
          <div key={label} className="ofs-plan-line">
            <dt data-mono={mono}>
              {label}
              {detail !== undefined && (
                <span className="ofs-plan-detail">{detail}</span>
              )}
            </dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {note !== undefined && <p className="ofs-plan-note">{note}</p>}
    </div>
  );
}

/** Under what a plan comes to: how it starts, what starts it, and the way out. */
export const PlanActs = (props: {
  readonly children: ReactNode;
  /** The way out, under that. */
  readonly out: ReactNode;
}) => (
  <div className="kit-box ofs-plan-acts">
    {props.children}
    <div className="ofs-plan-out">{props.out}</div>
  </div>
);
