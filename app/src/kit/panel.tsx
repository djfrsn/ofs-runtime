/**
 * A card of a page of cards, as the boards of the Scorers and the Benchmarks pages draw it: its
 * title, under it a line of what it holds, at the head's end what can be done with it, and then
 * what it holds. `Group` is a heading over several cards, on the page itself.
 */
import { type ReactNode, useId } from "react";
import "./kit.css";
import "./panel.css";

export function Panel(props: {
  readonly title: string;
  /** Beside the title: how what it holds is read. */
  readonly note?: string;
  /** A quiet line under the title. */
  readonly under?: ReactNode;
  /** At the end of the head, level with the title. */
  readonly action?: ReactNode;
  /** `snug` has less room around it: one of two side by side. */
  readonly look?: "roomy" | "snug";
  /** What it holds begins closer under the head: a row of chips. */
  readonly close?: boolean;
  /** What it holds reaches the card's edges: a table. */
  readonly flush?: boolean;
  /** Under a line at the card's end: short facts, side by side. */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}) {
  const { title, under, action, look = "roomy" } = props;
  const id = useId();
  return (
    <section
      className="kit-box ofs-panel"
      data-look={look}
      data-close={props.close || undefined}
      data-flush={props.flush || undefined}
      aria-labelledby={id}
    >
      <div className="ofs-panel-head">
        <div className="ofs-panel-words">
          <div className="ofs-panel-line">
            <h2 id={id} className="ofs-panel-title">
              {title}
            </h2>
            {props.note !== undefined && (
              <span className="ofs-panel-under">{props.note}</span>
            )}
          </div>
          {under !== undefined && <p className="ofs-panel-under">{under}</p>}
        </div>
        {action !== undefined && (
          <div className="ofs-panel-action">{action}</div>
        )}
      </div>
      <div className="ofs-panel-body">{props.children}</div>
      {props.foot !== undefined && (
        <div className="ofs-panel-foot">{props.foot}</div>
      )}
    </section>
  );
}

export function Group(props: {
  readonly title: string;
  /** Beside the title: what the cards under it have in common. */
  readonly note?: string;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="ofs-group" aria-labelledby={id}>
      <div className="ofs-group-head">
        <h2 id={id} className="ofs-group-title">
          {props.title}
        </h2>
        {props.note !== undefined && (
          <span className="ofs-group-note">{props.note}</span>
        )}
      </div>
      {props.children}
    </section>
  );
}

/** Two cards side by side: `lead` has the first much the wider, `even` a little. */
export const Panels = (props: {
  readonly split: "lead" | "even";
  /** One under the other. */
  readonly narrow?: boolean;
  readonly children: ReactNode;
}) => (
  <div
    className="ofs-panels"
    data-split={props.split}
    data-narrow={props.narrow || undefined}
  >
    {props.children}
  </div>
);

export interface PanelLine {
  /** What it is named for: `Most efficient`. */
  readonly label: string;
  /** What is named, an identifier; undefined where nothing is. */
  readonly name: string | undefined;
  /** Its numbers, at the line's end. */
  readonly value: string | undefined;
  /** Why there is a dash. */
  readonly why?: string;
}

const absent = (why: string) => (
  <span data-off title={why}>
    <span aria-hidden="true">–</span>
    <span className="kit-spoken">{why}</span>
  </span>
);

/** Lines of what is named for something, each with its numbers at its end. */
export const PanelLines = (props: { readonly lines: readonly PanelLine[] }) => (
  <dl className="ofs-panel-lines">
    {props.lines.map(({ label, name, value, why = "Not recorded" }) => (
      <div key={label}>
        <dt>{label}</dt>
        <dd>{name ?? absent(why)}</dd>
        <dd data-at="end">{value ?? absent(why)}</dd>
      </div>
    ))}
  </dl>
);
