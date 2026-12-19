/**
 * The kit's state symbols, named by their shape so that any set of states can use them: a task's
 * status, a trial's outcome, a proposal's state, a scorer's validation. Each shape differs from
 * every other in outline, not only in fill, so a state never depends on colour.
 */
import type { ReactNode } from "react";
import { KNOCK, STROKE } from "./icon-stroke.ts";

export type StateSymbolName =
  | "ring-dashed"
  | "ring-half"
  | "ring-slash"
  | "ring-tick"
  | "disc-tick"
  | "square-cross"
  | "diamond-bang"
  | "diamond-outline"
  | "triangle-bar";

export const STATE_SYMBOLS = {
  "ring-dashed": (
    <circle cx={8} cy={8} r={5.2} {...STROKE} strokeDasharray="2.2 2.2" />
  ),
  "ring-half": (
    <>
      <circle cx={8} cy={8} r={5.2} {...STROKE} />
      <path d="M8 2.8 A5.2 5.2 0 0 1 8 13.2 Z" fill="currentColor" />
    </>
  ),
  "ring-slash": (
    <>
      <circle cx={8} cy={8} r={5.2} {...STROKE} />
      <line x1={4.4} y1={11.6} x2={11.6} y2={4.4} {...STROKE} />
    </>
  ),
  "ring-tick": (
    <>
      <circle cx={8} cy={8} r={5.6} {...STROKE} />
      <path d="M5.4 8.2 7.2 10 10.6 6.2" {...STROKE} />
    </>
  ),
  "disc-tick": (
    <>
      <circle cx={8} cy={8} r={6} fill="currentColor" />
      <path
        d="M5.2 8.2 7.1 10 10.9 6"
        fill="none"
        className={KNOCK}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  "square-cross": (
    <>
      <rect
        x={2.2}
        y={2.2}
        width={11.6}
        height={11.6}
        rx={2}
        fill="currentColor"
      />
      <path
        d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8"
        className={KNOCK}
        strokeWidth={1.7}
        strokeLinecap="round"
      />
    </>
  ),
  "diamond-bang": (
    <>
      <path d="M8 1.8 14.2 8 8 14.2 1.8 8Z" fill="currentColor" />
      <path
        d="M8 5v3.4M8 10.6v.2"
        className={KNOCK}
        strokeWidth={1.7}
        strokeLinecap="round"
      />
    </>
  ),
  "diamond-outline": <path d="M8 2.2 13.8 8 8 13.8 2.2 8Z" {...STROKE} />,
  "triangle-bar": (
    <>
      <path d="M8 2.2 14 13.2H2Z" {...STROKE} />
      <path d="M8 6.6v3M8 11.3v.1" {...STROKE} />
    </>
  ),
} satisfies { readonly [S in StateSymbolName]: ReactNode };
