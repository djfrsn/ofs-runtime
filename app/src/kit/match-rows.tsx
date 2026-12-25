/**
 * Records that wait for a person to say whether they are finished (`match.tsx`), among the other
 * things that wait: one as a row with the way to its question, several as one row that opens to a
 * list of them, each with how much of it was found.
 */
import { type ReactNode, useId, useState } from "react";
import { ButtonLink } from "./button.tsx";
import { agoText, timeText } from "./format.ts";
import { StatusPill } from "./pill.tsx";
import { addressOf, type Place } from "./place.ts";
import { ShareBar } from "./progress.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { type Titled, TitleLink } from "./title.tsx";
import "./match-rows.css";

export interface MatchItem extends Titled {
  readonly id: string;
  readonly to: Place;
  /** The short id of what was found, and where that is. */
  readonly code: string;
  readonly on: string;
  /** How much of the record is there, in whole percent. */
  readonly percent: number;
  /** What it belongs to; without it where everything belongs to the same. */
  readonly of?: string | undefined;
  /** When it was found. */
  readonly at: string;
}

interface Shown {
  readonly items: readonly MatchItem[];
  /** The title of the row of several. */
  readonly title: string;
  /** The moment the rows are of: how long ago is counted from it. */
  readonly now: string;
  /** In a narrow place: each is a card of its own, and its words are the way to its question. */
  readonly narrow?: boolean;
}

const PILL = (
  <StatusPill
    bare
    state="ok"
    word="Looks finished"
    detail="something very like its work was found"
  />
);

const Since = (props: { readonly at: string; readonly now: string }) => (
  <time dateTime={props.at} title={timeText(props.at)}>
    {agoText(props.at, props.now)}
  </time>
);

const Row = (props: {
  readonly name: ReactNode;
  readonly facts: ReactNode;
  readonly action: ReactNode;
}) => (
  <div className="ofs-match-item">
    <span className="ofs-match-item-mark">
      <RecordIcon name="done" />
    </span>
    <div className="ofs-match-item-words">
      {props.name}
      <div className="ofs-match-item-facts">
        {PILL}
        <span className="ofs-match-item-line" aria-hidden="true" />
        <span>{props.facts}</span>
      </div>
    </div>
    {props.action}
  </div>
);

const One = (props: { readonly item: MatchItem; readonly now: string }) => {
  const { item, now } = props;
  return (
    <Row
      name={
        <TitleLink
          of={item}
          className="ofs-match-item-name"
          href={addressOf(item.to)}
        />
      }
      facts={
        <>
          <code>{item.code}</code> on {item.on} has {item.percent}% of its lines
          {item.of !== undefined && ` · ${item.of}`} ·{" "}
          <Since at={item.at} now={now} />
        </>
      }
      action={<ButtonLink text="Check" to={item.to} />}
    />
  );
};

const Narrow = (props: { readonly item: MatchItem; readonly now: string }) => {
  const { item, now } = props;
  return (
    <TitleLink of={item} className="ofs-match-card" href={addressOf(item.to)}>
      {(title) => (
        <>
          <span>
            {PILL}
            <Since at={item.at} now={now} />
          </span>
          {title}
          <span>
            <code>{item.code}</code> on {item.on} has {item.percent}% of its
            lines. Is it finished?
          </span>
        </>
      )}
    </TitleLink>
  );
};

/** What the several belong to, before the rest: the name where it is one, or how many. */
function ofWords(items: readonly MatchItem[]): string {
  const names = new Set(items.flatMap(({ of }) => of ?? []));
  const [first] = names;
  if (first === undefined) return "";
  return names.size === 1 ? `${first} · ` : `${names.size} factories · `;
}

function Several(props: Shown & { readonly first: MatchItem }) {
  const { items, title, now, first } = props;
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <Row
        name={
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            onClick={() => setOpen((was) => !was)}
          >
            <RecordIcon name={open ? "unfold" : "more"} />
            {title}
          </button>
        }
        facts={`${ofWords(items)}most alike first`}
        action={<ButtonLink text="Check one by one" to={first.to} />}
      />
      {open && (
        <ul id={id} className="ofs-match-list" aria-label={title}>
          {items.map((item) => (
            <li key={item.id}>
              <TitleLink
                of={item}
                className="ofs-match-list-name"
                href={addressOf(item.to)}
              />
              <span className="ofs-match-list-share">
                <ShareBar small share={item.percent / 100} />
                {item.percent}% on {item.on}
              </span>
              <code>{item.code}</code>
              <Since at={item.at} now={now} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The records in the order given: the first is the one that several begin with. */
export function MatchRows(props: Shown) {
  const { items, now, narrow = false } = props;
  const [first] = items;
  if (first === undefined) return null;
  return (
    <div className="ofs-match-rows" data-narrow={narrow}>
      {items.length > 1 ? (
        <Several {...props} first={first} />
      ) : narrow ? (
        <Narrow item={first} now={now} />
      ) : (
        <One item={first} now={now} />
      )}
    </div>
  );
}
