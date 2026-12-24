/**
 * How often a person was needed, as the design's Reliability board has it: a few numbers of which
 * the first is the largest, cards that hold a chart or counts by kind, and what stands in their
 * place when there is nothing to count. What is counted and does not weigh on the first number is
 * on a quiet ground and says "Not counted".
 */
import { type ReactNode, useId, useRef } from "react";
import { type DataState, InPlace, READY } from "./data-state.tsx";
import { Icon } from "./icon.tsx";
import { addressOf, type Place } from "./place.ts";
import { Tooltip } from "./tooltip.tsx";
import "./autonomy.css";

/** What a number or a card means, in a sentence or two. */
export interface Means {
  readonly text: string;
  /** Keeps it shown, for the workbench. */
  readonly open?: boolean;
}

/** A label and after it the button that says what it means, on hover, on focus and on a press. */
function Labelled(props: {
  readonly name: string;
  readonly about: Means;
  readonly children: ReactNode;
}) {
  const { name, about, children } = props;
  const line = useRef<HTMLSpanElement>(null);
  return (
    <span className="ofs-autonomy-label" ref={line}>
      {children}
      <Tooltip
        text={about.text}
        title={name}
        under={line}
        stays
        {...(about.open !== undefined && { open: about.open })}
      >
        <button type="button" className="ofs-autonomy-about">
          <span className="ofs-autonomy-about-icon">
            <Icon name="info" fine />
          </span>
          <span className="kit-spoken">About {name}</span>
        </button>
      </Tooltip>
    </span>
  );
}

const NotCounted = () => (
  <span className="ofs-autonomy-uncounted">Not counted</span>
);

/** How far a number is from the one of the period before. */
export interface Moved {
  readonly text: string;
  readonly went: "up" | "down";
  readonly good: boolean;
}

const ARROW = { up: "↑", down: "↓" };

/** One number: `lead` is the one the others explain, `uncounted` one that does not weigh on it. */
export function AutonomyTile(props: {
  readonly label: string;
  readonly about: Means;
  /** As it is written; `null` where none is recorded. */
  readonly value: string | null;
  readonly note: string;
  readonly look?: "lead" | "uncounted";
  /** Too little is behind it to lean on it. */
  readonly quiet?: boolean;
  readonly moved?: Moved | undefined;
  readonly state?: DataState;
}) {
  const { label, value, look, quiet = false, moved, state = READY } = props;
  const ready = state.kind === "ready";
  return (
    <div
      className="ofs-autonomy-tile"
      role="group"
      aria-label={label}
      aria-busy={state.kind === "loading"}
      data-look={look}
      data-quiet={quiet}
    >
      <span className="ofs-autonomy-head">
        <Labelled name={label} about={props.about}>
          <span className="ofs-autonomy-name">{label}</span>
        </Labelled>
        {look === "uncounted" && <NotCounted />}
      </span>
      <span className="ofs-autonomy-value">
        {ready && value !== null ? (
          <span>{value}</span>
        ) : (
          <InPlace state={state} empty="Not recorded" />
        )}
        {ready && moved !== undefined && (
          <span className="ofs-autonomy-moved" data-good={moved.good}>
            <span aria-hidden="true">{ARROW[moved.went]} </span>
            <span className="kit-spoken">{moved.went} </span>
            {moved.text}
          </span>
        )}
      </span>
      <span className="ofs-autonomy-note">{ready ? props.note : ""}</span>
    </div>
  );
}

/** The numbers side by side; those that do not fit go to a line of their own. */
export const AutonomyTiles = (props: { readonly children: ReactNode }) => (
  <div className="ofs-autonomy-tiles">{props.children}</div>
);

/** A card with its heading, what it means and a line under it. */
export function AutonomyCard(props: {
  readonly title: string;
  readonly about?: Means;
  readonly under: string;
  readonly uncounted?: boolean;
  /** The one number of the card, at the end of its heading. */
  readonly value?: ReactNode;
  readonly children: ReactNode;
}) {
  const { title, about, uncounted = false } = props;
  const id = useId();
  const heading = (
    <h2 id={id} className="ofs-autonomy-title">
      {title}
    </h2>
  );
  return (
    <section
      className="ofs-autonomy-card"
      aria-labelledby={id}
      data-look={uncounted ? "uncounted" : undefined}
    >
      <div className="ofs-autonomy-card-head">
        <div>
          {about === undefined ? (
            heading
          ) : (
            <Labelled name={title} about={about}>
              {heading}
            </Labelled>
          )}
          <div className="ofs-autonomy-under">{props.under}</div>
        </div>
        {uncounted && <NotCounted />}
        {props.value !== undefined && (
          <span className="ofs-autonomy-value">{props.value}</span>
        )}
      </div>
      {props.children}
    </section>
  );
}

/** Cards of kinds side by side, 16 apart; one that is `wide` takes a line of its own. */
export const AutonomyCards = (props: {
  readonly children: ReactNode;
  readonly wide?: ReactNode;
}) => (
  <div className="ofs-autonomy-cards">
    {props.children}
    {props.wide !== undefined && (
      <div className="ofs-autonomy-wide">{props.wide}</div>
    )}
  </div>
);

export interface KindRow {
  readonly id: string;
  readonly name: string;
  readonly count: number;
  /** The tasks behind the count; a count of none has no link. */
  readonly to?: Place | undefined;
  /** At the row's end: how many for each task, or how far from the period before. */
  readonly end: string;
}

function Count({ count, to }: Pick<KindRow, "count" | "to">) {
  const text = count.toLocaleString("en-US");
  const address = to === undefined ? undefined : addressOf(to);
  return address === undefined ? <>{text}</> : <a href={address}>{text}</a>;
}

/** What was done by kind, each with a bar as long as its count is of the largest. */
export function KindRows(props: {
  readonly label: string;
  readonly rows: readonly KindRow[];
  /** Awaited: the rows are there and hold no number. */
  readonly loading?: boolean;
}) {
  const { label, rows, loading = false } = props;
  const most = Math.max(1, ...rows.map(({ count }) => count));
  return (
    <ul className="ofs-autonomy-rows" aria-label={label} aria-busy={loading}>
      {rows.map(({ id, name, count, to, end }) => (
        <li key={id}>
          <span className="ofs-autonomy-row-name">{name}</span>
          <span className="ofs-autonomy-bar" aria-hidden="true">
            <span style={{ width: `${loading ? 0 : (100 * count) / most}%` }} />
          </span>
          <span className="ofs-autonomy-count" data-none={count === 0}>
            {loading ? "" : <Count count={count} to={to} />}
          </span>
          <span className="ofs-autonomy-end">{loading ? "" : end}</span>
        </li>
      ))}
    </ul>
  );
}

/** In place of the rows when nobody was needed: that is good, and it says what is behind it. */
export const NobodyNeeded = (props: {
  readonly title: string;
  readonly text: string;
}) => (
  <div className="ofs-autonomy-none">
    <span className="ofs-autonomy-none-tile">
      <Icon name="hand" fine />
    </span>
    <div>
      <div className="ofs-autonomy-none-title">{props.title}</div>
      <div className="ofs-autonomy-none-text">{props.text}</div>
    </div>
  </div>
);

/** A sentence in a card. */
export const AutonomyWords = (props: { readonly children: ReactNode }) => (
  <p className="ofs-autonomy-words">{props.children}</p>
);

/** Over the numbers when there are too few tasks behind them, with a way to more. */
export const FewNote = (props: {
  readonly lead: string;
  readonly text: string;
  readonly more?: { readonly label: string; readonly to: Place } | undefined;
}) => (
  <div className="ofs-autonomy-few" role="note">
    <Icon name="info" fine />
    <p>
      <strong>{props.lead}</strong> {props.text}
      {props.more !== undefined && (
        <>
          {" "}
          <a href={addressOf(props.more.to)}>{props.more.label}</a>
        </>
      )}
    </p>
  </div>
);
