/**
 * The parts of a form that plans a run of many trials, as the design's board has it: rows to take
 * or leave, a count with a step down and a step up, and a card with what the plan comes to.
 */
import { type ReactNode, useId } from "react";
import { Icon } from "./icon.tsx";
import "./choice.css";
import "./run-plan.css";

export interface PlanItem {
  readonly value: string;
  readonly label: string;
  /** A quiet line under the label. */
  readonly detail?: string | undefined;
  /** At the row's end, in the face of identifiers: where it is from. */
  readonly end?: string | undefined;
}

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
    <label key={item.value} className="ofs-plan-row">
      <input
        type="checkbox"
        className="kit-check"
        checked={props.chosen.has(item.value)}
        onChange={() => props.onToggle(item.value)}
      />
      <span className="ofs-plan-words">
        {item.label}
        {item.detail !== undefined && (
          <span className="ofs-plan-detail">{item.detail}</span>
        )}
      </span>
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

export interface PlanFigure {
  readonly value: string;
  /** Under the value: what it counts. */
  readonly unit: string;
}

export interface PlanLine {
  readonly label: string;
  readonly value: string;
  /** The line the card is read for. */
  readonly strong?: boolean;
}

/** What the plan comes to, and the controls that act on it. */
export function Estimate(props: {
  readonly title: string;
  readonly figures: readonly [PlanFigure, PlanFigure];
  readonly lines: readonly PlanLine[];
  /** What starts it. */
  readonly children: ReactNode;
  /** The way out, under that. */
  readonly out: ReactNode;
  /** How the figures are to be read. */
  readonly note: string;
}) {
  const id = useId();
  return (
    <div
      className="kit-box ofs-plan-estimate"
      role="group"
      aria-labelledby={id}
    >
      <h2 id={id} className="ofs-plan-title">
        {props.title}
      </h2>
      <dl className="ofs-plan-figures">
        {props.figures.map((figure) => (
          <div key={figure.unit} className="ofs-plan-figure">
            <dt>{figure.unit}</dt>
            <dd>{figure.value}</dd>
          </div>
        ))}
      </dl>
      <dl className="ofs-plan-lines">
        {props.lines.map((line) => (
          <div key={line.label} className="ofs-plan-line">
            <dt>{line.label}</dt>
            <dd data-strong={line.strong === true}>{line.value}</dd>
          </div>
        ))}
      </dl>
      <div className="ofs-plan-acts">
        {props.children}
        <div className="ofs-plan-out">{props.out}</div>
      </div>
      <p className="ofs-plan-note">{props.note}</p>
    </div>
  );
}
