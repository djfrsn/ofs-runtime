/**
 * The page's own icons, drawn as inline SVG (no icon font, no image from elsewhere). They are
 * decoration: each one stands beside a word that says the same, so each is hidden from a screen
 * reader. Strokes and fills are `currentColor`, so an icon takes the colour of its text.
 */
import type { ReactNode } from "react";
import type { TaskStatus } from "../../../src/ui/web/api-types.ts";

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function Svg(props: {
  readonly name: string;
  readonly size: number;
  readonly children: ReactNode;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={props.size}
      height={props.size}
      aria-hidden="true"
      focusable="false"
      data-slot="icon"
      data-icon={props.name}
      className="inline-block flex-none align-middle"
    >
      {props.children}
    </svg>
  );
}

/** The stroke drawn over a filled symbol, in the colour of the surface under it. */
const KNOCK = "stroke-surface";

/**
 * One symbol per status, so a status never depends on colour: a dashed ring (queued), a
 * half-filled ring (running), a diamond (at a gate), a disc with a tick (completed), a square with
 * a cross (failed), a slashed ring (cancelled).
 */
function statusSymbol(status: TaskStatus): ReactNode {
  switch (status) {
    case "queued":
      return (
        <circle cx={8} cy={8} r={5.2} {...STROKE} strokeDasharray="2.2 2.2" />
      );
    case "running":
      return (
        <>
          <circle cx={8} cy={8} r={5.2} {...STROKE} />
          <path d="M8 2.8 A5.2 5.2 0 0 1 8 13.2 Z" fill="currentColor" />
        </>
      );
    case "waiting_gate":
      return (
        <>
          <path d="M8 1.8 14.2 8 8 14.2 1.8 8Z" fill="currentColor" />
          <path
            d="M8 5v3.4M8 10.6v.2"
            className={KNOCK}
            strokeWidth={1.7}
            strokeLinecap="round"
          />
        </>
      );
    case "completed":
      return (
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
      );
    case "failed":
      return (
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
      );
    case "cancelled":
      return (
        <>
          <circle cx={8} cy={8} r={5.2} {...STROKE} />
          <line x1={4.4} y1={11.6} x2={11.6} y2={4.4} {...STROKE} />
        </>
      );
  }
}

export function StatusIcon(props: {
  readonly status: TaskStatus;
  readonly size?: number;
}) {
  return (
    <Svg name={`status-${props.status}`} size={props.size ?? 14}>
      {statusSymbol(props.status)}
    </Svg>
  );
}

export type IconName =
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
  | "kit";

function symbol(name: IconName): ReactNode {
  switch (name) {
    case "copy":
      return (
        <>
          <rect x={5.5} y={5.5} width={8} height={8} rx={1.5} {...STROKE} />
          <path
            d="M3.5 10.5h-.2A1.3 1.3 0 0 1 2 9.2V3.3C2 2.6 2.6 2 3.3 2h5.9c.7 0 1.3.6 1.3 1.3v.2"
            {...STROKE}
          />
        </>
      );
    case "check":
      return <path d="M3.5 8.5 6.5 11.5 12.5 4.5" {...STROKE} />;
    case "chevron":
      return <path d="M6 3.5 10.5 8 6 12.5" {...STROKE} />;
    case "person":
      return (
        <>
          <circle cx={8} cy={5.2} r={2.7} {...STROKE} />
          <path
            d="M2.8 14c.6-2.7 2.7-4.3 5.2-4.3s4.6 1.6 5.2 4.3"
            {...STROKE}
          />
        </>
      );
    case "error":
      return (
        <>
          <path d="M8 2 14.5 13.5h-13Z" {...STROKE} />
          <path d="M8 6.5v3.2M8 11.6v.1" {...STROKE} />
        </>
      );
    case "code":
      return (
        <path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" {...STROKE} />
      );
    case "dot":
      return <circle cx={8} cy={8} r={2.4} fill="currentColor" />;
    case "list":
      return (
        <path
          d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.1M2.5 8h.1M2.5 12h.1"
          {...STROKE}
        />
      );
    case "inbox":
      return (
        <path
          d="M2.2 9.5 4 3.2h8L13.8 9.5M2.2 9.5v3.3h11.6V9.5M2.2 9.5h3.3l.9 1.7h3.2l.9-1.7h3.3"
          {...STROKE}
        />
      );
    case "map":
      return (
        <>
          <rect x={2} y={1.8} width={6} height={4.4} rx={1} {...STROKE} />
          <rect x={8} y={9.8} width={6} height={4.4} rx={1} {...STROKE} />
          <path d="M5 6.2v2.3a1.5 1.5 0 0 0 1.5 1.5H8" {...STROKE} />
        </>
      );
    case "numbers":
      return (
        <>
          <path d="M2 14h12" {...STROKE} />
          <path
            d="M4.6 14V9.4M8 14V4.2M11.4 14v-6.6"
            {...STROKE}
            strokeWidth={2}
          />
        </>
      );
    case "measure":
      return (
        <>
          <rect
            x={1.6}
            y={4.6}
            width={12.8}
            height={6.8}
            rx={1.2}
            {...STROKE}
          />
          <path
            d="M4.4 4.6v2.4M7 4.6v3.4M9.6 4.6v2.4M12.2 4.6v3.4"
            {...STROKE}
          />
        </>
      );
    case "improve":
      return (
        <>
          <path d="M2.2 11.8 6 8l2.4 2.4L13.6 5" {...STROKE} />
          <path d="M9.8 5h3.9v3.9" {...STROKE} />
        </>
      );
    case "kit":
      return (
        <>
          <rect x={2} y={2} width={5} height={5} rx={1} {...STROKE} />
          <rect x={9} y={2} width={5} height={5} rx={2.5} {...STROKE} />
          <rect x={2} y={9} width={5} height={5} rx={0} {...STROKE} />
          <path d="M11.5 9 14 13.5H9Z" {...STROKE} />
        </>
      );
  }
}

export function Icon(props: {
  readonly name: IconName;
  readonly size?: number;
}) {
  return (
    <Svg name={props.name} size={props.size ?? 14}>
      {symbol(props.name)}
    </Svg>
  );
}

/** The product mark: four squares, one of them the accent. */
export function Mark() {
  return (
    <Svg name="mark" size={16}>
      <rect
        x={1.5}
        y={1.5}
        width={5.5}
        height={5.5}
        rx={1.2}
        fill="currentColor"
      />
      <rect
        x={9}
        y={1.5}
        width={5.5}
        height={5.5}
        rx={1.2}
        fill="currentColor"
        opacity={0.45}
      />
      <rect
        x={1.5}
        y={9}
        width={5.5}
        height={5.5}
        rx={1.2}
        fill="currentColor"
        opacity={0.45}
      />
      <rect
        x={9}
        y={9}
        width={5.5}
        height={5.5}
        rx={1.2}
        className="fill-accent"
      />
    </Svg>
  );
}
