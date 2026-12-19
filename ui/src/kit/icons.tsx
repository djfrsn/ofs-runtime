/**
 * The page's own icons, drawn as inline SVG (no icon font, no image from elsewhere). They are
 * decoration: each one stands beside a word that says the same, so each is hidden from a screen
 * reader. Strokes and fills are `currentColor`, so an icon takes the colour of its text.
 *
 * `IconFrame` is the frame every icon is drawn in (a 16-unit square, hidden, `data-slot="icon"`);
 * a view that needs a symbol of its own draws it inside one, with `STROKE` for its lines. A name
 * is either a drawing (`DrawingName`) or a state's shape (`StateSymbolName`).
 */
import type { ReactNode } from "react";
import type { TaskStatus } from "../../../src/ui/server/api-types.ts";
import { DRAWINGS, type DrawingName } from "./icon-drawings.tsx";
import { STATE_SYMBOLS, type StateSymbolName } from "./icon-states.tsx";

export function IconFrame(props: {
  /** Said in `data-icon`, for a theme and a test. */
  readonly name: string;
  readonly size?: number;
  readonly children: ReactNode;
}) {
  const size = props.size ?? 14;
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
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

/**
 * One symbol per status, so a status never depends on colour: a dashed ring (queued), a
 * half-filled ring (running), a diamond with a bang (at a gate, where a person is needed), a
 * plain diamond (waiting for the next run of a command stage, where nobody is), a disc with a
 * tick (completed), a square with a cross (failed), a slashed ring (cancelled).
 */
const STATUS_SYMBOL = {
  queued: "ring-dashed",
  running: "ring-half",
  waiting_gate: "diamond-bang",
  waiting_retry: "diamond-outline",
  completed: "disc-tick",
  failed: "square-cross",
  cancelled: "ring-slash",
} satisfies { readonly [S in TaskStatus]: StateSymbolName };

export function StatusIcon(props: {
  readonly status: TaskStatus;
  readonly size?: number;
}) {
  return (
    <IconFrame name={`status-${props.status}`} size={props.size ?? 14}>
      {STATE_SYMBOLS[STATUS_SYMBOL[props.status]]}
    </IconFrame>
  );
}

export type IconName = DrawingName | StateSymbolName;

const SYMBOLS = { ...DRAWINGS, ...STATE_SYMBOLS } satisfies {
  readonly [N in IconName]: ReactNode;
};

function isIconName(name: string): name is IconName {
  return Object.hasOwn(SYMBOLS, name);
}

/** Every icon name, drawings first, then shapes: what the kit page shows. */
export const ICON_NAMES: readonly IconName[] =
  Object.keys(SYMBOLS).filter(isIconName);

export function Icon(props: {
  readonly name: IconName;
  readonly size?: number;
  /** Said in `data-icon` instead of the name: what the symbol stands for ("outcome-pass"). */
  readonly meaning?: string | undefined;
}) {
  return (
    <IconFrame name={props.meaning ?? props.name} size={props.size ?? 14}>
      {SYMBOLS[props.name]}
    </IconFrame>
  );
}

/** The product mark: four squares, one of them the accent. */
export function Mark() {
  return (
    <IconFrame name="mark" size={16}>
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
    </IconFrame>
  );
}
