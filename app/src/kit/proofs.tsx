/**
 * The evidence of a task beyond its criteria: a section with its heading line, the card of the
 * proofs with a row for each (its runs, their output in place, a notice of a test that changed, a
 * file that was kept), and a card of recorded decisions. The card that says whether the task's
 * tables are what its log says is `integrity.tsx`.
 */
import { type ReactNode, useId } from "react";
import { Icon } from "./icon.tsx";
import "./link.css";
import "./proofs.css";
import { RecordIcon, type RecordIconName } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

/** A part of the evidence under its own heading; a quiet note ends the heading's line. */
export function EvidenceSection(props: {
  readonly title: string;
  readonly note?: string | undefined;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="ofs-proofs-section" role="group" aria-labelledby={id}>
      <div className="ofs-proofs-heading">
        <h2 id={id}>{props.title}</h2>
        {props.note !== undefined && <span>{props.note}</span>}
      </div>
      {props.children}
    </div>
  );
}

/** A card of rows. `lead` is the line over them: a few words in bold, and what they mean. */
export const ProofsCard = (props: {
  readonly lead?: { readonly title: string; readonly text: string } | undefined;
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-proofs">
    {props.lead !== undefined && (
      <p className="ofs-proofs-lead">
        <b>{props.lead.title}</b>
        {props.lead.text}
      </p>
    )}
    <ul aria-label={props.label}>{props.children}</ul>
  </div>
);

/** One proof: which criterion it is of, its kind or command, and under them what was collected. */
export const ProofRow = (props: {
  /** The criterion's id: its title, for who was told only that. */
  readonly id: string;
  /** The criterion, in a line of words. */
  readonly criterion: ReactNode;
  readonly name: string;
  readonly icon?: RecordIconName;
  readonly children?: ReactNode;
}) => (
  <li className="ofs-proofs-row" title={props.id}>
    <RecordIcon name={props.icon ?? "check"} />
    <p className="ofs-proofs-name">
      <span>{props.criterion}</span>
      <code title={props.name}>{props.name}</code>
    </p>
    <div className="ofs-proofs-under">{props.children}</div>
  </li>
);

/** The runs of a proof on one line, an arrow between two, and what ends the line. */
export const ProofRuns = (props: {
  readonly children: ReactNode;
  readonly end?: ReactNode;
}) => (
  <div className="ofs-proofs-runs">
    <ol>{props.children}</ol>
    {props.end}
  </div>
);

export type ProofTone = "ok" | "fail" | "warn" | "plain";

/** A word for how something ended, with a dot in its colour. */
export const ProofPill = (props: {
  readonly tone: ProofTone;
  readonly text: string;
}) => (
  <span className="ofs-proofs-pill" data-tone={props.tone}>
    <span />
    {props.text}
  </span>
);

/** One run: how it ended, where it ran, on which commit, and how long it took. */
export const ProofRun = (props: {
  readonly tone: ProofTone;
  readonly word: string;
  /** `at base`, `at`: the words before the commit. */
  readonly at: string;
  readonly commit: string;
  readonly took: string;
}) => (
  <li className="ofs-proofs-run">
    <RecordIcon name="more" />
    <ProofPill tone={props.tone} text={props.word} />
    <span>
      {props.at} <code>{props.commit}</code> · {props.took}
    </span>
  </li>
);

/** The way to what the runs wrote, which opens under them in place. */
export const ProofOutputSwitch = (props: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly controls: string;
  readonly about: string;
}) => (
  <button
    type="button"
    className="ofs-proofs-output"
    aria-expanded={props.open}
    aria-controls={props.controls}
    onClick={() => props.onOpenChange(!props.open)}
  >
    Output
    <span className="kit-spoken"> of {props.about}</span>
  </button>
);

/** What one run wrote, as text: never as markup. `note` stands in its place, or under it. */
export const ProofText = (props: {
  readonly label: string;
  readonly text: string | undefined;
  readonly note?: string | undefined;
}) => (
  <figure className="ofs-proofs-text">
    <figcaption>{props.label}</figcaption>
    {props.text !== undefined && (
      // It scrolls by itself, so the keyboard reaches it.
      <pre aria-label={props.label} tabIndex={0}>
        {props.text}
      </pre>
    )}
    {props.note !== undefined && <p>{props.note}</p>}
  </figure>
);

/** A quiet line under a proof: its status where it did not pass, or what it lacks. */
export const ProofLine = (props: {
  readonly tone?: ProofTone;
  readonly pill?: string | undefined;
  readonly children: ReactNode;
}) => (
  <p className="ofs-proofs-line">
    {props.pill !== undefined && (
      <ProofPill tone={props.tone ?? "plain"} text={props.pill} />
    )}
    <span>{props.children}</span>
  </p>
);

/** A notice that something about a proof needs a look: flagged, and not failed. */
export const ProofFlag = (props: {
  readonly title: string;
  readonly children: ReactNode;
  readonly action?: ReactNode;
}) => (
  <div className="ofs-proofs-flag">
    <RecordIcon name="warning" />
    <div>
      <b>{props.title}</b>
      <p>{props.children}</p>
    </div>
    {props.action}
  </div>
);

/** What the evidence does not serve yet, as the button it will be: switched off, and it says so. */
export const ProofOff = (props: {
  readonly text: string;
  /** What it is about, read to who does not see where it stands. */
  readonly about: string;
}) => (
  <Tooltip text="Not built yet">
    <button type="button" className="ofs-proofs-off" aria-disabled="true">
      {props.text}
      <span className="kit-spoken">: {props.about}</span>
    </button>
  </Tooltip>
);

/**
 * A file the runtime kept: the place of its picture, which is not served here, with what kind of
 * file it is; beside it its kind, its name and what is known of it.
 */
export const ProofFile = (props: {
  readonly kind: string;
  readonly mediaType: string;
  /** Its whole path, as its title. */
  readonly path: string;
  readonly name: string;
  readonly facts: string;
  readonly children?: ReactNode;
}) => (
  <div className="ofs-proofs-file">
    <div className="ofs-proofs-tile">
      <RecordIcon name="file" />
      <span>{props.mediaType}</span>
      <span>The picture is not shown here.</span>
    </div>
    <div>
      <span className="ofs-proofs-kind">{props.kind}</span>
      <b title={props.path}>{props.name}</b>
      <p>{props.facts}</p>
      {props.children}
    </div>
  </div>
);

/**
 * A link under the card to something the server serves on a page of its own, under that page's own
 * policy: it opens in a new tab that cannot reach back to this one. `Link` opens a new tab only for
 * an address outside, and this one is the server's own.
 */
export const ProofsWay = (props: {
  readonly text: string;
  readonly href: string;
  readonly note?: string | undefined;
}) => (
  <p className="ofs-proofs-way">
    <a
      className="ofs-link"
      data-small="true"
      href={props.href}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span className="ofs-link-text">{props.text}</span>
      <Icon name="outside" />
      <span className="kit-spoken">(opens in a new tab)</span>
    </a>
    {props.note !== undefined && <span>{props.note}</span>}
  </p>
);

/** One recorded decision: its id and what was chosen, and under them each thing known of it. */
export const DecisionRow = (props: {
  readonly id: string;
  readonly chosen: string;
  readonly facts: readonly {
    readonly label: string;
    readonly value: string;
    /** The value by its identifiers, as its title. */
    readonly known?: string;
    readonly mono?: boolean;
  }[];
  /** A later decision replaced it. */
  readonly replaced?: boolean;
}) => (
  <li className="ofs-proofs-row" data-replaced={props.replaced || undefined}>
    <RecordIcon name="trigger" />
    <p className="ofs-proofs-chosen">
      <code>{props.id}</code>
      {props.chosen}
    </p>
    <dl className="ofs-proofs-facts">
      {props.facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd data-mono={fact.mono || undefined} title={fact.known}>
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  </li>
);
