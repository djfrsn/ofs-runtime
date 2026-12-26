/**
 * Who or what started a thing: a mark for its kind (a person, an agent, an automation) and a short
 * name. `StartChip` is it among the facts of a row, `StartName` in a line of text, `StarterChip`
 * beside the state of the one thing a page shows.
 */
import { createContext, type ReactNode, useContext } from "react";
import { Tooltip } from "./tooltip.tsx";
import "./start-mark.css";

export type StartKind = "person" | "agent" | "automation";

export interface ShownStart {
  readonly kind: StartKind;
  /** The name alone: of the person, the agent or the automation. */
  readonly name: string;
  /** By which way, or what for: `CLI`, `Schedule`, `#412`. */
  readonly more?: string | undefined;
  /** Who or what, and how, as its title: `Started by agent · Terminal`. */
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

/** Its name as this reader reads it. */
function useCalled({ kind, name }: ShownStart): string {
  const reader = useContext(Reader);
  return kind === "person" && name === reader ? "You" : name;
}

/** What it is, for who does not see it; a name that is the kind says it. */
const SpokenKind = ({
  start: { kind, name },
}: {
  readonly start: ShownStart;
}) =>
  name !== KIND_WORD[kind] && (
    <span className="kit-spoken">{KIND_WORD[kind]}: </span>
  );

function Named({ start }: { readonly start: ShownStart }) {
  const { kind, more } = start;
  const called = useCalled(start);
  return (
    <>
      <StartMark kind={kind} />
      <SpokenKind start={start} />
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

/**
 * Who or what alone, whole however long; how is said while the pointer or the focus is on it, and
 * after a press.
 */
export function StarterChip({ start }: { readonly start: ShownStart }) {
  const called = useCalled(start);
  return (
    <Tooltip text={start.detail} stays>
      <span className="ofs-starter" tabIndex={0}>
        <SpokenKind start={start} />
        {called}
      </span>
    </Tooltip>
  );
}
