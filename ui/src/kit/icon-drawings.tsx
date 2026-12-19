/**
 * The kit's named icons: the page's own (navigation, copy, a person), one for each kind of event
 * on a task's timeline, and the map's zoom. Each is drawn on a 16-unit square in `currentColor`.
 */
import type { ReactNode } from "react";
import { STROKE } from "./icon-stroke.ts";

export type DrawingName =
  | "copy"
  | "check"
  | "chevron"
  | "person"
  | "error"
  | "code"
  | "dot"
  | "list"
  | "inbox"
  | "map"
  | "numbers"
  | "measure"
  | "improve"
  | "kit"
  | "turn"
  | "check-ran"
  | "shield"
  | "edge"
  | "gate"
  | "output"
  | "commit"
  | "session"
  | "score"
  | "proof"
  | "stage"
  | "runtime"
  | "unknown"
  | "link"
  | "kickback"
  | "zoom-in"
  | "zoom-out"
  | "fit";

const CHEVRON = <path d="M6 3.5 10.5 8 6 12.5" {...STROKE} />;

const NAVIGATION = {
  list: (
    <path
      d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.1M2.5 8h.1M2.5 12h.1"
      {...STROKE}
    />
  ),
  inbox: (
    <path
      d="M2.2 9.5 4 3.2h8L13.8 9.5M2.2 9.5v3.3h11.6V9.5M2.2 9.5h3.3l.9 1.7h3.2l.9-1.7h3.3"
      {...STROKE}
    />
  ),
  map: (
    <>
      <rect x={2} y={1.8} width={6} height={4.4} rx={1} {...STROKE} />
      <rect x={8} y={9.8} width={6} height={4.4} rx={1} {...STROKE} />
      <path d="M5 6.2v2.3a1.5 1.5 0 0 0 1.5 1.5H8" {...STROKE} />
    </>
  ),
  numbers: (
    <>
      <path d="M2 14h12" {...STROKE} />
      <path d="M4.6 14V9.4M8 14V4.2M11.4 14v-6.6" {...STROKE} strokeWidth={2} />
    </>
  ),
  measure: (
    <>
      <rect x={1.6} y={4.6} width={12.8} height={6.8} rx={1.2} {...STROKE} />
      <path d="M4.4 4.6v2.4M7 4.6v3.4M9.6 4.6v2.4M12.2 4.6v3.4" {...STROKE} />
    </>
  ),
  improve: (
    <>
      <path d="M2.2 11.8 6 8l2.4 2.4L13.6 5" {...STROKE} />
      <path d="M9.8 5h3.9v3.9" {...STROKE} />
    </>
  ),
  kit: (
    <>
      <rect x={2} y={2} width={5} height={5} rx={1} {...STROKE} />
      <rect x={9} y={2} width={5} height={5} rx={2.5} {...STROKE} />
      <rect x={2} y={9} width={5} height={5} rx={0} {...STROKE} />
      <path d="M11.5 9 14 13.5H9Z" {...STROKE} />
    </>
  ),
};

const PAGE = {
  copy: (
    <>
      <rect x={5.5} y={5.5} width={8} height={8} rx={1.5} {...STROKE} />
      <path
        d="M3.5 10.5h-.2A1.3 1.3 0 0 1 2 9.2V3.3C2 2.6 2.6 2 3.3 2h5.9c.7 0 1.3.6 1.3 1.3v.2"
        {...STROKE}
      />
    </>
  ),
  check: <path d="M3.5 8.5 6.5 11.5 12.5 4.5" {...STROKE} />,
  chevron: CHEVRON,
  person: (
    <>
      <circle cx={8} cy={5.2} r={2.7} {...STROKE} />
      <path d="M2.8 14c.6-2.7 2.7-4.3 5.2-4.3s4.6 1.6 5.2 4.3" {...STROKE} />
    </>
  ),
  error: (
    <>
      <path d="M8 2 14.5 13.5h-13Z" {...STROKE} />
      <path d="M8 6.5v3.2M8 11.6v.1" {...STROKE} />
    </>
  ),
  code: <path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" {...STROKE} />,
  dot: <circle cx={8} cy={8} r={2.4} fill="currentColor" />,
  link: (
    <path
      d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.3-2.3a2.6 2.6 0 0 0-3.7-3.7l-.6.6M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.2 9.1a2.6 2.6 0 0 0 3.7 3.7l.6-.6"
      {...STROKE}
    />
  ),
  "zoom-in": (
    <>
      <circle cx={7} cy={7} r={4.5} {...STROKE} />
      <path d="M10.3 10.3 14 14M5 7h4M7 5v4" {...STROKE} />
    </>
  ),
  "zoom-out": (
    <>
      <circle cx={7} cy={7} r={4.5} {...STROKE} />
      <path d="M10.3 10.3 14 14M5 7h4" {...STROKE} />
    </>
  ),
  fit: <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" {...STROKE} />,
};

/** One for each kind of event on a task's timeline (`person`, `error`, `code` are above). */
const TIMELINE = {
  turn: (
    <path
      d="M2.5 4.2c0-.9.7-1.6 1.6-1.6h7.8c.9 0 1.6.7 1.6 1.6v5c0 .9-.7 1.6-1.6 1.6H7l-3 2.6v-2.6h0c-.9 0-1.5-.7-1.5-1.6Z"
      {...STROKE}
    />
  ),
  "check-ran": (
    <>
      <rect x={2.5} y={2.5} width={11} height={11} rx={2} {...STROKE} />
      <path d="M5 8.2 7 10.2 11 6" {...STROKE} />
    </>
  ),
  shield: (
    <path
      d="M8 1.8 13 3.6v4c0 3-2.2 5.3-5 6.6-2.8-1.3-5-3.6-5-6.6v-4Z"
      {...STROKE}
    />
  ),
  edge: <path d="M2.5 8h10M9.5 4.5 13 8l-3.5 3.5" {...STROKE} />,
  gate: <path d="M3 14V4.5L8 2l5 2.5V14M6 14V9h4v5" {...STROKE} />,
  output: (
    <>
      <path d="M3 2.5h10v11H3Z" {...STROKE} />
      <path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" {...STROKE} />
    </>
  ),
  commit: (
    <>
      <circle cx={8} cy={8} r={2.6} {...STROKE} />
      <path d="M1.5 8h3.9M10.6 8h3.9" {...STROKE} />
    </>
  ),
  session: (
    <>
      <path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2Z" {...STROKE} />
      <path d="M5.5 7h5" {...STROKE} />
    </>
  ),
  score: (
    <path
      d="M8 2.2 9.7 6l4.1.4-3.1 2.7.9 4-3.6-2.1-3.6 2.1.9-4L2.2 6.4 6.3 6Z"
      {...STROKE}
    />
  ),
  proof: (
    <>
      <path d="M4 2.5h5.5L12 5v8.5H4Z" {...STROKE} />
      <path d="M6 9.2 7.4 10.6 10 8" {...STROKE} />
    </>
  ),
  stage: CHEVRON,
  runtime: (
    <>
      <circle cx={8} cy={8} r={2} {...STROKE} />
      <path
        d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M3.6 12.4 5 11M11 5l1.4-1.4"
        {...STROKE}
      />
    </>
  ),
  unknown: (
    <>
      <rect
        x={2.5}
        y={2.5}
        width={11}
        height={11}
        rx={2}
        {...STROKE}
        strokeDasharray="2 2"
      />
      <path
        d="M6.4 6.4a1.7 1.7 0 1 1 2.3 1.6c-.5.2-.7.6-.7 1.1M8 11.3v.1"
        {...STROKE}
      />
    </>
  ),
  /** Sent back to an earlier stage: an arrow that turns back. */
  kickback: (
    <>
      <path d="M6 3.5 2.5 7 6 10.5" {...STROKE} />
      <path d="M2.8 7h7.2a3.5 3.5 0 0 1 0 7H8" {...STROKE} />
    </>
  ),
};

export const DRAWINGS = {
  ...NAVIGATION,
  ...PAGE,
  ...TIMELINE,
} satisfies { readonly [N in DrawingName]: ReactNode };
