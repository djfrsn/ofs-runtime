/**
 * Cases, a row each in a card of rows: what kind of thing it is on a tile, its name as the way to
 * its page, its state in words, a line of what it is made of, a line of how it came to be, and at
 * the end the button that leads on or the day it ended.
 */
import type { ReactNode } from "react";
import { ButtonLink } from "./button.tsx";
import "./case-list.css";
import { agoText, timeText } from "./format.ts";
import { Icon, type IconName } from "./icon.tsx";
import { FactLine } from "./page-head.tsx";
import { Badge, StatusPill } from "./pill.tsx";
import type { State } from "./state-mark.tsx";

/** What a case changes: the factory's files, a repository's code, this machine, or nothing. */
export type CaseKind = "factory" | "code" | "machine" | "nothing" | "unknown";

const KINDS = {
  factory: { icon: "definition", word: "Factory" },
  code: { icon: "code", word: "Code" },
  machine: { icon: "hand", word: "This machine" },
  nothing: { icon: "less", word: "No change" },
  unknown: { icon: "help", word: "Not known yet" },
} satisfies Record<CaseKind, { icon: IconName; word: string }>;

/** The kind of a case as a small badge, in the colour of its tile. */
export const KindBadge = (props: { readonly kind: CaseKind }) => (
  <span className="kit-kind" data-kind={props.kind}>
    <Icon name={KINDS[props.kind].icon} size="micro" />
    {KINDS[props.kind].word}
  </span>
);

/** A state in words; `none` is a word that is no state. */
export interface CaseState {
  readonly state: State | "none";
  readonly word: string;
  /** More of it, as the title of the word. */
  readonly detail?: string | undefined;
}

export const CaseStatus = ({ state, word, detail }: CaseState) =>
  state === "none" ? (
    <Badge text={word} />
  ) : (
    <StatusPill
      state={state}
      word={word}
      mark="dot"
      {...(detail !== undefined && { detail })}
    />
  );

/** How long ago, with the moment as its title; in words where nobody recorded it. */
export function Ago(props: {
  readonly at: string | null;
  readonly now: string;
}) {
  const { at, now } = props;
  if (at === null) return <span>time not recorded</span>;
  const ago = agoText(at, now);
  return (
    <time dateTime={at} title={timeText(at)}>
      {/^\d/.test(ago) ? `${ago} ago` : ago}
    </time>
  );
}

export interface CaseRow {
  readonly id: string;
  /** The address of its page. */
  readonly to: string;
  readonly kind: CaseKind;
  readonly title: string;
  readonly state: CaseState;
  /** What it is made of, after its kind. */
  readonly facts: readonly string[];
  /** How it came to be, before how long ago. */
  readonly start: string;
  /** Since when; null where nobody recorded it. */
  readonly at: string | null;
  /** The label of the button that leads to its page; without one, the row ends with nothing. */
  readonly action?: string | undefined;
}

function Case({ row, now }: { readonly row: CaseRow; readonly now: string }) {
  const { to, kind, title, state, facts, start, at, action } = row;
  return (
    <li className="kit-case">
      <span className="kit-case-tile" data-kind={kind} aria-hidden="true">
        <Icon name={KINDS[kind].icon} />
      </span>
      <div className="kit-case-words">
        <div className="kit-case-line">
          <a className="kit-case-title" href={to}>
            {title}
          </a>
          <CaseStatus {...state} />
        </div>
        <FactLine before={<KindBadge kind={kind} />} facts={facts} />
        <FactLine
          icon="clock"
          facts={[start, <Ago key="at" at={at} now={now} />]}
        />
      </div>
      {action !== undefined && (
        <div className="kit-case-end">
          <ButtonLink
            size="row"
            to={{ kind: "inside", path: to }}
            text={action}
          />
        </div>
      )}
    </li>
  );
}

/** The rows in the order given; without one, a line that says so. */
export function CaseList(props: {
  /** What the rows are; the list's accessible name. */
  readonly label: string;
  readonly rows: readonly CaseRow[];
  /** The moment the rows are of: how long ago is counted from it. */
  readonly now: string;
  /** What stands there without a row. */
  readonly empty: string;
  /** What stands after the last row: the way to more of them. */
  readonly more?: ReactNode;
}) {
  const { label, rows, now, empty, more } = props;
  if (rows.length === 0) return <p className="kit-cases-none">{empty}</p>;
  return (
    <ul className="kit-cases" aria-label={label}>
      {rows.map((row) => (
        <Case key={row.id} row={row} now={now} />
      ))}
      {more !== undefined && more !== false && (
        <li className="kit-cases-more">{more}</li>
      )}
    </ul>
  );
}

/**
 * A card of cases that are over, closed until it is asked for: its name, how many, and what they
 * are.
 */
export const CasesDone = (props: {
  readonly title: string;
  readonly count: number | undefined;
  readonly beside: string;
  readonly open?: boolean;
  readonly onOpen?: (open: boolean) => void;
  readonly children: ReactNode;
}) => (
  <details
    className="kit-cases-done"
    open={props.open}
    onToggle={(event) => props.onOpen?.(event.currentTarget.open)}
  >
    <summary className="kit-cases-done-row">
      <span className="kit-cases-done-turn">
        <Icon name="next" size="small" />
      </span>
      <span className="kit-cases-done-title">{props.title}</span>
      {props.count !== undefined && (
        <span className="kit-cases-done-count">
          {props.count.toLocaleString("en-US")}
        </span>
      )}
      <span className="kit-cases-done-beside">{props.beside}</span>
    </summary>
    {props.children}
  </details>
);
