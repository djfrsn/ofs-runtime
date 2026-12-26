/**
 * What happens in a thing at this moment, in at most three lines: its state and for how long, what
 * happens in it, and who does it. `NowCard` is the card of a row that is pointed at, `NowLine` the
 * same words on the one line of a row. Only what waits on the reader is filled.
 */
import type { ReactNode } from "react";
import { AgentMark } from "./agent-mark.tsx";
import "./now.css";
import { type StartKind, StartMark } from "./start-mark.tsx";

/** The marks of the states, on the design's grid of 24. */
const ICONS = {
  agent: (
    <>
      <path d="M4 20l1-4.5L16 4.5a2 2 0 0 1 3 0l.5.5a2 2 0 0 1 0 3L8.5 19z" />
      <path d="M14 6.5l3.5 3.5" />
    </>
  ),
  quiet: <path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z" />,
  checks: (
    <>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <path d="m3 6 1.2 1.2L6.5 5M3 12l1.2 1.2L6.5 11M3 18l1.2 1.2L6.5 17" />
    </>
  ),
  fixing: (
    <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5" />
  ),
  review: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  back: (
    <>
      <path d="M9 5 4 10l5 5" />
      <path d="M4 10h10a6 6 0 0 1 0 12h-2" transform="translate(0 -2.5)" />
    </>
  ),
  forge: (
    <>
      <circle cx="6" cy="6" r="2.4" />
      <circle cx="6" cy="18" r="2.4" />
      <circle cx="18" cy="18" r="2.4" />
      <path d="M6 8.4v7.2M18 15.6V10a4 4 0 0 0-4-4h-2.5M14 3.5 11.5 6 14 8.5" />
    </>
  ),
  land: <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14" />,
  machine: (
    <path d="M7 3.5h10M7 20.5h10M8 3.5c0 5 8 6 8 8.5s-8 3.5-8 8.5M16 3.5c0 5-8 6-8 8.5s8 3.5 8 8.5" />
  ),
  limit: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M10 9v6M14 9v6" />
    </>
  ),
  you: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4.5" />
      <path d="M9.7 9.6a2.4 2.4 0 1 1 3.4 2.3c-.8.4-1.1.8-1.1 1.6" />
      <path d="M12 16.3h.01" />
    </>
  ),
  queued: <circle cx="12" cy="12" r="8" className="ofs-now-dashes" />,
  offline: <path d="M12 3.5v8M7 6.5a8 8 0 1 0 10 0" />,
  failed: <path d="M6 6l12 12M18 6 6 18" />,
  cancelled: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m6 6 12 12" />
    </>
  ),
  done: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>
  ),
  held: <path d="M9 5.5v13M15 5.5v13" />,
  command: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <path d="M7.5 9.5l3 2.5-3 2.5" />
    </>
  ),
} satisfies Record<string, ReactNode>;

type NowIconName = keyof typeof ICONS;

/** What the colour of the mark says; `you` alone fills the card. */
type NowTone =
  | "run"
  | "ok"
  | "fail"
  | "wait"
  | "quiet"
  | "held"
  | "warn"
  | "you";

export interface NowWords {
  readonly tone: NowTone;
  readonly icon: NowIconName;
  /** The state in words. */
  readonly state: string;
  /** What the state means, as its title, where its word does not say it. */
  readonly detail?: string | undefined;
  /** For how long, or how long ago: `14m`, `2h ago`; absent where it is not known. */
  readonly time?: string | undefined;
  /** What happens now or happened; the question where the thing waits on the reader. */
  readonly now?: string | undefined;
  /** How many of how many are done. */
  readonly count?: { readonly done: number; readonly of: number } | undefined;
  /** Who does it or did it. */
  readonly who?:
    | {
        readonly text: string;
        /** The agent whose mark stands before it. */
        readonly adapter?: string | undefined;
        /** The id of its model, where the text has its everyday name. */
        readonly model?: string | undefined;
        readonly kind?: StartKind | undefined;
      }
    | undefined;
}

const NowIcon = ({ name }: { readonly name: NowIconName }) => (
  <svg
    className="kit-icon ofs-now-icon"
    data-now={name}
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    {ICONS[name]}
  </svg>
);

/** The most parts a ring is cut into: of more, none could be told from the next. */
const PARTS = 12;
/** The part of its room that a segment leaves open, on a ring of 100. */
const OPEN = 5;

/** How many are done as a ring of as many parts, and in figures. */
function Count({ done, of }: NonNullable<NowWords["count"]>) {
  const parts = Math.min(of, PARTS);
  const room = 100 / parts;
  const full = Math.floor((done / of) * parts);
  return (
    <span className="ofs-now-count">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <g transform="rotate(-90 8 8)">
          {Array.from({ length: parts }, (_, at) => (
            <circle
              key={at}
              cx="8"
              cy="8"
              r="6"
              pathLength="100"
              data-part={at < full ? "done" : at === full ? "now" : "next"}
              strokeDasharray={`${room - OPEN} ${100 - room + OPEN}`}
              strokeDashoffset={-at * room}
            />
          ))}
        </g>
      </svg>
      <span aria-hidden="true">
        {done}/{of}
      </span>
      <span className="kit-spoken">
        {done} of {of} done
      </span>
    </span>
  );
}

function Who({ who }: { readonly who: NonNullable<NowWords["who"]> }) {
  return (
    <span className="ofs-now-who">
      {who.adapter !== undefined && <AgentMark adapter={who.adapter} low />}
      {who.kind !== undefined && <StartMark kind={who.kind} />}
      <span>{who.text}</span>
    </span>
  );
}

/** Up to three lines, and the id of a model under them, on a card that is as high as those it has: what is not known takes no room. */
export function NowCard({ words }: { readonly words: NowWords }) {
  const { tone, icon, state, detail, time, now, count, who } = words;
  return (
    <span className="ofs-now-card" data-tone={tone} title={detail}>
      <span className="ofs-now-head">
        <NowIcon name={icon} />
        <b>{state}</b>{" "}
        {time !== undefined && <span className="ofs-now-time">{time}</span>}
      </span>{" "}
      {(now !== undefined || count !== undefined) && (
        <span className="ofs-now-what">
          {now !== undefined && <span className="ofs-now-text">{now}</span>}{" "}
          {count !== undefined && <Count {...count} />}
        </span>
      )}{" "}
      {who !== undefined && <Who who={who} />}
      {/* In sight and no title: the card itself comes on hover, and lets the pointer through. */}
      {who?.model !== undefined && (
        <>
          {" "}
          <code className="ofs-now-model">{who.model}</code>
        </>
      )}
    </span>
  );
}

/** The same words but for who does it, on the one line of a row that says that itself. */
export function NowLine(props: { readonly words: NowWords }) {
  const { tone, icon, state, detail, time, now, count } = props.words;
  return (
    <span className="ofs-now-line" data-tone={tone} title={detail}>
      <NowIcon name={icon} />
      <b>{state}</b>{" "}
      {now !== undefined && <span className="ofs-now-text">{now}</span>}{" "}
      {count !== undefined && <Count {...count} />}{" "}
      {time !== undefined && <span className="ofs-now-time">{time}</span>}
    </span>
  );
}
