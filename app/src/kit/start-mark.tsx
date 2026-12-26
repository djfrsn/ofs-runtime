/**
 * Who or what started a thing: a mark for its kind (a person, an agent, an automation) and a short
 * name. `StartChip` is it among the facts of a row, `StartName` in a line of text.
 */
import { createContext, type ReactNode, useContext } from "react";
import "./start-mark.css";

export type StartKind = "person" | "agent" | "automation";

export interface ShownStart {
  readonly kind: StartKind;
  /** The name alone: of the person, the agent or the automation. */
  readonly name: string;
  /** By which way, or what for: `CLI`, `Schedule`, `#412`. */
  readonly more?: string | undefined;
  /** The whole of it in a sentence, as its title. */
  readonly detail: string;
}

/** The name of the person at the page, who is called "You" there; undefined until it is known. */
export const Reader = createContext<string | undefined>(undefined);

const MARKS = {
  person: (
    <>
      <circle cx="12" cy="8" r="3.8" />
      <path d="M4.5 20c.6-4 3.6-6 7.5-6s6.9 2 7.5 6" />
    </>
  ),
  agent: (
    <>
      <rect x="4.5" y="8" width="15" height="11.5" rx="3.5" />
      <path d="M12 8V4.5M9.3 12.7v1.8M14.7 12.7v1.8M2.5 12.5v3M21.5 12.5v3" />
    </>
  ),
  automation: <path d="M13 2.5 4.5 13.5H11l-1 8L18.5 10.5H12z" />,
} satisfies Record<StartKind, ReactNode>;

/** What one is called that has no name. */
export const KIND_WORD = {
  person: "Person",
  agent: "Agent",
  automation: "Automation",
} satisfies Record<StartKind, string>;

/** The mark alone, before a name. */
export const StartMark = ({ kind }: { readonly kind: StartKind }) => (
  <svg
    className="kit-icon ofs-start-mark"
    data-start={kind}
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    {MARKS[kind]}
  </svg>
);

function Named({ start }: { readonly start: ShownStart }) {
  const { kind, name, more } = start;
  const reader = useContext(Reader);
  const called = kind === "person" && name === reader ? "You" : name;
  return (
    <>
      <StartMark kind={kind} />
      {/* What the mark says, for who does not see it; a name that is the kind says it. */}
      {name !== KIND_WORD[kind] && (
        <span className="kit-spoken">{KIND_WORD[kind]}: </span>
      )}
      <span className="ofs-start-name">
        {more === undefined ? called : `${called} · ${more}`}
      </span>
    </>
  );
}

export const StartChip = ({ start }: { readonly start: ShownStart }) => (
  <span className="kit-chip ofs-start-chip" title={start.detail}>
    <Named start={start} />
  </span>
);

export const StartName = ({ start }: { readonly start: ShownStart }) => (
  <span className="ofs-start" title={start.detail}>
    <Named start={start} />
  </span>
);
