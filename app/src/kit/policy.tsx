/**
 * The page of an autonomy policy: its head with its two views, and its record: the numbers it is
 * held against, how far it is from keeping a gate closed, every assessment, and a replay over
 * earlier tasks. Its settings as they are written are in `policy-settings.tsx`. Nothing here
 * acts: what the design lets a person press is drawn, off.
 */
import { type ReactNode, useId } from "react";
import { Off } from "./off.tsx";
import "./policy.css";
import { RecordIcon } from "./record-icon.tsx";

export type PolicyTone = "ok" | "warn" | "fail" | "policy";

/** A few words in a pill; a state has its words, never its colour alone. */
export const PolicyChip = (props: {
  readonly text: string;
  readonly tone?: PolicyTone | undefined;
  readonly icon?: "cross";
}) => (
  <span className="ofs-policy-chip" data-tone={props.tone}>
    {props.icon !== undefined && <RecordIcon name={props.icon} />}
    {props.text}
  </span>
);

/** The head of the page, over either view. Its views are not pages yet: both are drawn, off. */
export const PolicyHead = (props: {
  readonly gate: string;
  readonly mode: "shadow" | "enforce";
  readonly view: "policy" | "record";
  readonly labelled: number;
  readonly needed: number;
}) => (
  <header className="ofs-policy-head">
    <div className="ofs-policy-head-top">
      <div className="ofs-policy-head-words">
        <div className="ofs-policy-head-line">
          <span className="ofs-policy-tile">
            <RecordIcon name="security" />
          </span>
          <h1 className="ofs-policy-title">Autonomy policy</h1>
          <span className="ofs-policy-mode">
            <RecordIcon name={props.mode === "shadow" ? "eye" : "security"} />
            {props.mode === "shadow" ? "Shadow" : "Enforce"}
          </span>
        </div>
        <p className="ofs-policy-lead">
          When the <code>{props.gate}</code> gate may go ahead without asking a
          person.
        </p>
      </div>
      <div className="ofs-policy-head-end">
        <span className="ofs-policy-readonly">
          <RecordIcon name="lock" />
          Read-only · edit in <code>factory.yaml</code>
        </span>
        <Off
          text="Open in editor"
          about="the factory's file"
          size="full"
          icon="pencil"
        />
      </div>
    </div>
    <ul className="ofs-policy-tabs">
      {(["policy", "record"] as const).map((view) => (
        <li key={view}>
          <span
            className="ofs-policy-tab"
            aria-current={props.view === view ? "page" : undefined}
          >
            {view === "policy" ? "Policy" : "Record"}
            {view === "record" && (
              <span className="ofs-policy-tab-count">
                {props.labelled}/{props.needed}
                <span className="kit-spoken"> labelled answers</span>
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  </header>
);

/** The body of either view: its parts in a column. */
export const PolicyBody = (props: {
  readonly look?: "settings";
  readonly children: ReactNode;
}) => (
  <div className="ofs-policy" data-look={props.look}>
    {props.children}
  </div>
);

export interface PolicyStat {
  readonly label: string;
  readonly value: string;
  /** After the value, quieter: "/ 20". */
  readonly unit?: string | undefined;
  /** The value is an identifier. */
  readonly mono?: boolean | undefined;
  /** A line that says the number is within its limit. */
  readonly good?: string | undefined;
  readonly note: string;
}

/** The numbers a reader looks for first. */
export const PolicyStats = (props: {
  readonly stats: readonly PolicyStat[];
}) => (
  <div className="ofs-policy-kpis">
    {props.stats.map((stat) => (
      <div
        key={stat.label}
        className="ofs-policy-kpi"
        role="group"
        aria-label={stat.label}
      >
        <div className="ofs-policy-kpi-label">
          {stat.label}
          <RecordIcon name="info" />
        </div>
        <div className="ofs-policy-kpi-value" data-mono={stat.mono}>
          {stat.value}
          {stat.unit !== undefined && (
            <span className="ofs-policy-kpi-unit"> {stat.unit}</span>
          )}
        </div>
        {stat.good !== undefined && (
          <div className="ofs-policy-kpi-good">{stat.good}</div>
        )}
        <div className="ofs-policy-kpi-note" title={stat.note}>
          {stat.note}
        </div>
      </div>
    ))}
  </div>
);

/** A card of the page: its title, a line about it, and what stands at the end of its head. */
export function PolicyCard(props: {
  readonly title: string;
  readonly lead?: ReactNode;
  /** A word over the title: "Step 1". */
  readonly over?: string | undefined;
  readonly end?: ReactNode;
  /** `set`: a card of settings, with less room. */
  readonly look?: "set";
  readonly children?: ReactNode;
}) {
  const id = useId();
  return (
    <section
      className="ofs-policy-card"
      data-look={props.look}
      aria-labelledby={id}
    >
      <div className="ofs-policy-card-head">
        <div className="ofs-policy-card-words">
          {props.over !== undefined && (
            <span className="ofs-policy-card-over">{props.over}</span>
          )}
          <h2 id={id} className="ofs-policy-card-title">
            {props.title}
          </h2>
          {props.lead !== undefined && (
            <p className="ofs-policy-card-lead">{props.lead}</p>
          )}
        </div>
        {props.end}
      </div>
      {props.children}
    </section>
  );
}

export interface PolicyMeter {
  readonly label: string;
  /** The number in words: "14 of 20". */
  readonly said: string;
  /** How much of the bar is filled, and where its limit stands, both of 100. */
  readonly share: number;
  readonly limit: number;
  readonly tone?: "ok" | "fail" | undefined;
  readonly chip?: { readonly text: string; readonly tone: PolicyTone };
  readonly note: string;
}

const percent = (share: number) => `${Math.max(0, Math.min(100, share))}%`;

/** Bars, each with a mark where its limit is; `small` inside a row of settings. */
export const PolicyMeters = (props: {
  readonly meters: readonly PolicyMeter[];
  readonly size?: "small";
}) => (
  <div className="ofs-policy-meters" data-size={props.size}>
    {props.meters.map((meter) => (
      <div key={meter.label} className="ofs-policy-meter">
        <div className="ofs-policy-meter-head">
          <span className="ofs-policy-meter-name">{meter.label}</span>
          <span className="ofs-policy-meter-said">{meter.said}</span>
          {meter.chip !== undefined && props.size === undefined && (
            <span className="ofs-policy-meter-end">
              <PolicyChip {...meter.chip} />
            </span>
          )}
        </div>
        <svg className="ofs-policy-bar" aria-hidden="true">
          <rect width="100%" height="100%" />
          <rect
            className="ofs-policy-bar-fill"
            data-tone={meter.tone}
            width={percent(meter.share)}
            height="100%"
          />
          <line
            className="ofs-policy-bar-mark"
            x1={percent(meter.limit)}
            x2={percent(meter.limit)}
            y1={props.size === "small" ? "-33%" : "-30%"}
            y2={props.size === "small" ? "133%" : "130%"}
          />
        </svg>
        <div>{meter.note}</div>
      </div>
    ))}
  </div>
);

/** How far the record is from letting the policy keep a gate closed, and what its numbers mean. */
export const PolicyReadiness = (props: {
  readonly needed: number;
  readonly missLimit: number;
  readonly ready: boolean;
  readonly meters: readonly PolicyMeter[];
}) => (
  <PolicyCard
    title="Enforce readiness"
    lead={`Enforce unlocks at ${props.needed} samples and ≤ ${props.missLimit}% misses. Until then the gate opens as before.`}
    end={
      <PolicyChip
        text={props.ready ? "Ready for enforce" : "Shadow until ready"}
        tone={props.ready ? "ok" : "warn"}
      />
    }
  >
    <PolicyMeters meters={props.meters} />
    <div className="ofs-policy-explains">
      <div className="ofs-policy-explain">
        <h3 className="ofs-policy-explain-title">A miss</h3>
        <p className="ofs-policy-explain-words">
          The policy said <b>no-person</b>, and you then asked for changes. A
          miss is the costly mistake: a change that needed you would have gone
          on alone.
        </p>
      </div>
      <div className="ofs-policy-explain">
        <h3 className="ofs-policy-explain-title">Why both numbers</h3>
        <p className="ofs-policy-explain-words">
          A policy that sends everything to you agrees often and saves nothing.
          One that rarely misses, but misses on the changes that matter, is
          worse than none.
        </p>
      </div>
    </div>
  </PolicyCard>
);

export interface PolicyRowData {
  readonly id: string;
  readonly name: string;
  /** When, and whether it still counts: "13d ago". */
  readonly when: string;
  /** The digest of an older policy, whose rows are shown and not counted. */
  readonly older?: string | undefined;
  readonly gate: string;
  readonly by: string;
  readonly says: "no-person" | "person";
  readonly answer?: string | undefined;
  /** `null`: the policy asked for a person, so it cannot have missed. */
  readonly miss: boolean | null;
}

/** Every assessment of the gate, newest first. */
export const PolicyAssessments = (props: {
  readonly lead: string;
  readonly total: number;
  readonly rows: readonly PolicyRowData[];
}) => (
  <PolicyCard
    title="Recent assessments"
    lead={props.lead}
    end={<PolicyChip text={`All ${props.total}`} />}
  >
    <div className="ofs-policy-scroll">
      <table className="ofs-policy-table">
        <thead>
          <tr>
            <th data-col="task">Task</th>
            <th data-col="gate">Gate</th>
            <th data-col="by">Decided by</th>
            <th data-col="said">Policy said</th>
            <th data-col="answer">You answered</th>
            <th data-col="miss">Miss?</th>
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => (
            <tr key={row.id}>
              <td>
                <span className="ofs-policy-task" title={row.name}>
                  {row.name}
                </span>
                <span className="ofs-policy-task-when">
                  {row.when}
                  {row.older !== undefined && (
                    <>
                      {" "}
                      · <code>digest {row.older}</code> · older policy, not
                      counted
                    </>
                  )}
                </span>
              </td>
              <td>
                <code>{row.gate}</code>
              </td>
              <td>{row.by}</td>
              <td>
                <PolicyChip
                  text={row.says === "person" ? "Person" : "No person"}
                  tone={row.says === "person" ? undefined : "policy"}
                />
              </td>
              <td data-quiet={row.answer === undefined ? true : undefined}>
                {row.answer === undefined ? (
                  "not answered"
                ) : (
                  <code>{row.answer}</code>
                )}
              </td>
              <td data-quiet>
                {row.miss === true ? (
                  <PolicyChip text="Miss" tone="fail" icon="cross" />
                ) : row.miss === false ? (
                  "No"
                ) : (
                  "—"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </PolicyCard>
);

/** What the policy would have done over earlier tasks; the replay itself is a command for now. */
export const PolicyReplay = (props: {
  readonly replay?:
    | {
        readonly tasks: number;
        readonly wouldSkip: number;
        /** When, and under which digest: "Last replay 1h ago · digest a3f91c". */
        readonly when: string;
        /** What sent the others to a person. */
        readonly note: ReactNode;
      }
    | undefined;
}) => (
  <PolicyCard
    title="Replay over past tasks"
    lead="What the policy would have done on earlier tasks"
  >
    <div className="ofs-policy-replay-act">
      <Off
        text="Replay steps 1–2"
        about="over the tasks of the log"
        size="full"
        icon="clock"
      />
      <span>
        Runs steps 1–2 over the log at no model cost. Add <code>--judge</code>{" "}
        to ask the judge too.
      </span>
    </div>
    {props.replay !== undefined && (
      <div className="ofs-policy-replay">
        <div className="ofs-policy-replay-counts">
          <span>
            <b>{props.replay.tasks}</b> tasks replayed
          </span>
          <span data-tone="policy">
            <b>{props.replay.wouldSkip}</b> would skip a person
          </span>
          <span>
            <b>{props.replay.tasks - props.replay.wouldSkip}</b> need a person
          </span>
          <span className="ofs-policy-replay-when">{props.replay.when}</span>
        </div>
        <svg className="ofs-policy-replay-bar" aria-hidden="true">
          <rect
            width={percent(
              props.replay.tasks === 0
                ? 0
                : (100 * props.replay.wouldSkip) / props.replay.tasks,
            )}
            height="100%"
          />
        </svg>
        <p className="ofs-policy-replay-note">{props.replay.note}</p>
      </div>
    )}
  </PolicyCard>
);
