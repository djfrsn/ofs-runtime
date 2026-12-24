/**
 * The parts of a page of numbers, as the design's Metrics board has them: a number on a card of its
 * own, a card with a heading over a few of them, and a number that leads to the tasks behind it.
 */
import { type ReactNode, useId } from "react";
import { type DataState, InPlace, READY } from "./data-state.tsx";
import { Icon } from "./icon.tsx";
import { addressOf, type Place } from "./place.ts";
import { Tooltip } from "./tooltip.tsx";
import "./metric.css";

/** A number in the ink of numbers. With a place it is a link to what is behind it. */
export function Figure(props: {
  readonly text: string;
  readonly to?: Place | undefined;
  /** What the link leads to, for a screen reader: `the 41 tasks`. */
  readonly leads?: string;
}) {
  const address = props.to === undefined ? undefined : addressOf(props.to);
  if (address === undefined)
    return <span className="ofs-figure">{props.text}</span>;
  return (
    <a className="ofs-figure" href={address} title={props.leads}>
      {props.text}
    </a>
  );
}

/** Words of the design for what the control room cannot do yet: they are there, off, and say so. */
export const NotBuiltWords = (props: { readonly text: string }) => (
  <Tooltip text="Not built yet">
    <button type="button" className="ofs-metric-off" aria-disabled="true">
      {props.text}
    </button>
  </Tooltip>
);

/** How far the number is from the one of the period before. */
export interface Shift {
  /** As it is written: `12%`, `6m`, `2 pts`; `new` where there was none before. */
  readonly text: string;
  /** Not given where nothing moved, or nothing can be said. */
  readonly went?: "up" | "down" | undefined;
  /** Whether that is good for this number. Said by the colour; the arrow says which way. */
  readonly tone?: "good" | "bad" | undefined;
  /** What it is compared with: `previous 90 days`. */
  readonly against: string;
}

const ARROW = { up: "↑", down: "↓" };
const SPOKEN = { up: "up", down: "down" };

function ShiftLine({ text, went, tone, against }: Shift) {
  return (
    <span className="ofs-kpi-shift">
      <span className="ofs-kpi-went" data-tone={tone}>
        {went !== undefined && (
          <>
            <span aria-hidden="true">{ARROW[went]} </span>
            <span className="kit-spoken">{SPOKEN[went]} </span>
          </>
        )}
        {text}
      </span>{" "}
      vs {against}
    </span>
  );
}

/** What the number means, behind a small icon that takes the focus. */
const About = (props: { readonly label: string; readonly detail: string }) => (
  <Tooltip text={props.detail} stays>
    <button type="button" className="ofs-kpi-about">
      <Icon name="info" size="small" />
      <span className="kit-spoken">About {props.label}</span>
    </button>
  </Tooltip>
);

/** What a number leaves out, on a quiet chip; the whole of it is said on hover and on focus. */
export interface Caveat {
  readonly text: string;
  readonly detail: string;
}

const CaveatChip = ({ text, detail }: Caveat) => (
  <Tooltip text={detail} stays>
    <button type="button" className="ofs-kpi-caveat">
      <span className="ofs-kpi-caveat-chip">
        <Icon name="info" size="small" />
        <span>{text}</span>
      </span>
    </button>
  </Tooltip>
);

/** The lines under a number, in the order they stand in. */
const KPI_LINES = ["shift", "note", "caveat"] as const;
type KpiLine = (typeof KPI_LINES)[number];

/** The lines under a number; while it loads, the room of those that will come with it. */
function KpiLines(props: {
  readonly ready: boolean;
  readonly holds: readonly KpiLine[];
  readonly shift: Shift | undefined;
  readonly note: string | undefined;
  readonly caveat: Caveat | undefined;
}) {
  const { ready, holds, shift, note, caveat } = props;
  if (!ready)
    return KPI_LINES.filter((line) => holds.includes(line)).map((line) => (
      <span key={line} className={`ofs-kpi-${line}`} />
    ));
  return (
    <>
      {shift !== undefined && <ShiftLine {...shift} />}
      {note !== undefined && (
        <span className="ofs-kpi-note" title={note}>
          {note}
        </span>
      )}
      {caveat !== undefined && <CaveatChip {...caveat} />}
    </>
  );
}

/**
 * One number a reader looks for first, on a card of its own. While it loads it holds the size it
 * will have: `holds` names the lines under the number that will come with it.
 */
export function Kpi(props: {
  readonly label: string;
  /** What the number means: an icon after the label says it on hover and on focus. */
  readonly detail?: string;
  /** The number as it is written; `null` where none is recorded. */
  readonly value: string | null;
  /** Where the things behind the number are listed. */
  readonly to?: Place | undefined;
  readonly shift?: Shift | undefined;
  /** One quiet line under it: what the number is made of. */
  readonly note?: string | undefined;
  /** What the number leaves out, on a chip under it. */
  readonly caveat?: Caveat | undefined;
  readonly state?: DataState;
  readonly holds?: readonly KpiLine[];
}) {
  const { label, detail = "", value, shift, note, state = READY } = props;
  const { holds = [] } = props;
  const ready = state.kind === "ready";
  return (
    <div
      className="ofs-kpi"
      role="group"
      aria-label={label}
      aria-busy={state.kind === "loading"}
    >
      <span className="ofs-kpi-label">
        <span>{label}</span>
        {detail.trim() !== "" && <About label={label} detail={detail} />}
      </span>
      <span className="ofs-kpi-value">
        {ready && value !== null ? (
          <Figure text={value} to={props.to} />
        ) : (
          <InPlace state={state} empty="Not recorded" />
        )}
      </span>
      <KpiLines
        ready={ready}
        holds={holds}
        shift={shift}
        note={note}
        caveat={props.caveat}
      />
    </div>
  );
}

/** Numbers on cards of one width, as many to a row as the page has room for. */
export const KpiRow = (props: { readonly children: ReactNode }) => (
  <div className="ofs-kpi-row">{props.children}</div>
);

/**
 * Two cards side by side as the design divides them: the first takes the wider share, and under
 * the width that holds both, each takes a row.
 */
export const MetricPair = (props: {
  readonly wide: ReactNode;
  readonly narrow: ReactNode;
}) => (
  <div className="ofs-metric-pair">
    <div>{props.wide}</div>
    <div>{props.narrow}</div>
  </div>
);

/** A card of a page of numbers: its heading, a line under it, and a quiet sentence at its foot. */
export function MetricCard(props: {
  readonly title: string;
  readonly under?: string | undefined;
  /** A control for the whole card, at the end of its heading's line. */
  readonly action?: ReactNode;
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="ofs-metric-card" aria-labelledby={id}>
      <div className="ofs-metric-head">
        <div>
          <h2 id={id} className="ofs-metric-title">
            {props.title}
          </h2>
          {props.under !== undefined && (
            <div className="ofs-metric-under">{props.under}</div>
          )}
        </div>
        {props.action}
      </div>
      {props.children}
      {props.foot !== undefined && (
        <p className="ofs-metric-foot">{props.foot}</p>
      )}
    </section>
  );
}

/** Two or three numbers side by side, each under its name. */
export const Figures = (props: {
  readonly items: readonly {
    readonly name: string;
    /** `null` where none is recorded. */
    readonly value: string | null;
  }[];
}) => (
  <dl className="ofs-metric-figures">
    {props.items.map(({ name, value }) => (
      <div key={name}>
        <dt className="ofs-metric-figures-name">{name}</dt>
        <dd className="ofs-metric-figures-value">{value ?? "–"}</dd>
      </div>
    ))}
  </dl>
);

/** One quiet line under all the cards, after a small icon. */
export const MetricNote = (props: { readonly text: string }) => (
  <p className="ofs-metric-note">
    <Icon name="info" size="small" />
    <span>{props.text}</span>
  </p>
);

/** In a card with nothing to show: why. */
export const MetricEmpty = (props: { readonly text: string }) => (
  <div className="ofs-metric-empty">{props.text}</div>
);
