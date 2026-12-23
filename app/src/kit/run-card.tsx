/**
 * What a run came to, in one card: what it recommends, the facts of the run three abreast, and at
 * the card's end, behind a line, the one number over all of it. What nothing works out yet is a
 * dash at its place, at the size its number will have.
 */
import "./card.css";
import "./run-card.css";
import "./series-colour.css";

export interface RunFact {
  readonly label: string;
  /** Undefined where nothing is recorded: a dash. */
  readonly value: string | undefined;
  /** An identifier. */
  readonly mono?: boolean;
  /** Why there is a dash, as its title. */
  readonly why?: string;
}

const Missing = ({ why }: { readonly why: string }) => (
  <span title={why}>
    <span aria-hidden="true">–</span>
    <span className="kit-spoken">{why}</span>
  </span>
);

export function RunCard(props: {
  /** Over the name: `Overall recommendation`. */
  readonly lead: string;
  /** What is recommended, an identifier; undefined when nothing is. */
  readonly name: string | undefined;
  /** The colour of what is recommended, as it has it elsewhere on the page. */
  readonly series?: number;
  /** Why nothing is recommended: the title of the dash, and a line under it. */
  readonly why: string;
  readonly facts: readonly RunFact[];
  /** The number over all of it, at the card's end. */
  readonly overall: {
    readonly label: string;
    readonly value: string | undefined;
    readonly note: string;
  };
}) {
  const { lead, name, series, why, facts, overall } = props;
  return (
    <div className="kit-box ofs-run-card">
      <div className="ofs-run-main">
        <div
          className="ofs-run-lead"
          role="group"
          aria-label={lead}
          aria-disabled={name === undefined || undefined}
        >
          <span className="ofs-run-label">{lead}</span>
          <span className="ofs-run-name">
            {name !== undefined && (
              <span className="ofs-run-dot" data-series={series ?? 1} />
            )}
            {name ?? <Missing why={why} />}
          </span>
        </div>
        <dl className="ofs-run-facts">
          {facts.map(({ label, value, mono, why: reason }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd data-mono={mono || undefined} title={value}>
                {value ?? <Missing why={reason ?? "Not recorded"} />}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div
        className="ofs-run-overall"
        role="group"
        aria-label={overall.label}
        aria-disabled={overall.value === undefined || undefined}
      >
        <span className="ofs-run-label">{overall.label}</span>
        <span className="ofs-run-value">
          {overall.value ?? <Missing why={overall.note} />}
        </span>
        <span className="ofs-run-note">{overall.note}</span>
      </div>
    </div>
  );
}
