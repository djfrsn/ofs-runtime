/**
 * What a stage came to, in one card: the outcome first, then the facts, then who did it. The same
 * for every kind of stage; while the stage runs, the first line says what is running now. A part
 * that has nothing to say is not there.
 */
import type { ReactNode } from "react";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import "./stage-summary.css";

interface SummaryFact {
  readonly label: string;
  readonly value: ReactNode;
}

/** One part of who did it, by what it is: the model, the worker, the cost, the person. */
export interface ByPart {
  readonly id: string;
  readonly said: ReactNode;
}

export function StageSummary(props: {
  /** Its name, where a page has more than one. */
  readonly label?: string | undefined;
  /** The outcome: what was done, a verdict, a question. */
  readonly lead?: ReactNode;
  /** Whether it went well, as a mark before the outcome. */
  readonly mark?: "good" | "bad" | undefined;
  /** Under the outcome: what the agent of a stage that runs thought last. */
  readonly quote?: ReactNode;
  readonly facts?: readonly SummaryFact[] | undefined;
  /** Under the facts: the things a fact counts, one line each. */
  readonly list?: ReactNode;
  /** Who did it: the model, the worker, the cost; or the person. Each is parted from the next. */
  readonly by?: readonly ByPart[] | undefined;
  /** Before who did it, where that is a person. */
  readonly byIcon?: RecordIconName | undefined;
}) {
  const { lead, mark, facts = [], list, by = [], byIcon } = props;
  if (lead === undefined && facts.length === 0 && by.length === 0) return null;
  return (
    <section className="ofs-summary" aria-label={props.label ?? "Summary"}>
      {lead !== undefined && (
        <div className="ofs-summary-lead">
          {mark !== undefined && (
            <span className="ofs-summary-mark" data-mark={mark}>
              <RecordIcon name={mark === "good" ? "done" : "wrong"} />
            </span>
          )}
          <div>{lead}</div>
        </div>
      )}
      {props.quote}
      {facts.length > 0 && (
        <dl className="ofs-summary-facts">
          {facts.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {list !== undefined && <div className="ofs-summary-list">{list}</div>}
      {by.length > 0 && (
        <p className="ofs-summary-by">
          {byIcon !== undefined && <RecordIcon name={byIcon} />}
          {by.map(({ id, said }) => (
            <span key={id}>{said}</span>
          ))}
        </p>
      )}
    </section>
  );
}
