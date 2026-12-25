/**
 * What stands behind a thing, a row each in a card of rows: its name, which may lead on, what it
 * is by an identifier, and a sentence or two about it.
 */
import { Link } from "./link.tsx";
import type { Place } from "./place.ts";
import { type Titled, TitleLink } from "./title.tsx";
import "./entry-list.css";

export interface Entry {
  readonly id: string;
  readonly title: string;
  /** The title is what a task is called: this, with its ticket under it. */
  readonly of?: Titled | undefined;
  /** The title is an identifier, such as a file's path. */
  readonly mono?: boolean;
  /** The address the title leads to. */
  readonly to?: string | undefined;
  /** At the end of the title's line: an identifier, or when. */
  readonly end?: string | undefined;
  /** What it is, in a word or an identifier, before the sentences. */
  readonly facts?: readonly {
    readonly text: string;
    /** The identifier of what it names, as its title. */
    readonly known?: string | undefined;
  }[];
  /** Sentences about it, each with what it says of: `Expected to prevent`, and the words. */
  readonly lines: readonly {
    readonly label?: string;
    readonly text: string;
    /** Where the words lead, when they are an address. */
    readonly to?: Place;
  }[];
}

function EntryRow({ entry }: { readonly entry: Entry }) {
  const { title, of, mono, to, end, facts = [], lines } = entry;
  return (
    <li className="kit-entry">
      <div className="kit-entry-head">
        {to !== undefined && of !== undefined ? (
          <TitleLink of={of} className="kit-entry-title" href={to} />
        ) : to === undefined ? (
          <span className="kit-entry-title" data-mono={mono}>
            {title}
          </span>
        ) : (
          <a className="kit-entry-title" data-mono={mono} href={to}>
            {title}
          </a>
        )}
        {end !== undefined && <span className="kit-entry-end">{end}</span>}
      </div>
      {facts.length > 0 && (
        <div className="kit-entry-facts">
          {facts.map(({ text, known }) => (
            <span key={text} title={known}>
              {text}
            </span>
          ))}
        </div>
      )}
      {lines
        .filter(({ text }) => text.trim() !== "")
        .map(({ label, text, to: place }) => (
          <p key={`${label}: ${text}`} className="kit-entry-text">
            {label !== undefined && (
              <span className="kit-entry-label">{label}: </span>
            )}
            {place === undefined ? text : <Link small text={text} to={place} />}
          </p>
        ))}
    </li>
  );
}

export function EntryList(props: {
  readonly label: string;
  readonly entries: readonly Entry[];
  readonly empty: string;
}) {
  const { label, entries, empty } = props;
  if (entries.length === 0) return <p className="kit-entries-none">{empty}</p>;
  return (
    <ul className="kit-entries" aria-label={label}>
      {entries.map((entry) => (
        <EntryRow key={entry.id} entry={entry} />
      ))}
    </ul>
  );
}
