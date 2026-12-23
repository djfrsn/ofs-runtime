/**
 * What a diagram is drawn of: a box, a card around boxes and a line between them, each at the
 * place it is given, and the two measures a drawing needs: text cut to its room, and the path of
 * a line with its corners rounded.
 */
import type { KeyboardEvent } from "react";
import { IconAt, type IconName } from "./icon.tsx";

/** A tint for the icon of a stage. It only helps to tell stages apart: the name says which it is. */
/** The four of the design's stages and none; then the six tints of a tile, by their tokens' names, which a factory may choose. */
export type Hue =
  | "triage"
  | "spec"
  | "implement"
  | "security"
  | "neutral"
  | "tile-teal"
  | "tile-sand"
  | "tile-plum"
  | "tile-slate"
  | "tile-blue"
  | "tile-rose";

/** What stands at a stage now: a task that runs, or one that waits on a person. */
type NodeMark = "run" | "warn";

interface Placed {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface DiagramNode extends Placed {
  readonly id: string;
  readonly name: string;
  /** What it is, read with its name: "stage", "gate". */
  readonly what: string;
  readonly icon: IconName;
  readonly hue?: Hue;
  /** How many, with the word for it ("12 visits"); a place is held while it is not known. */
  readonly count?: string | undefined;
  /** Whether a count will stand here: a start, an end and a gate have none. */
  readonly counted?: boolean;
  readonly mark?: NodeMark | undefined;
  /** What the mark says, read with the name and shown as its title. */
  readonly markWords?: string | undefined;
}

/** A card around the boxes of a scope, with its name on its upper edge and a line on its lower. */
export interface DiagramCard extends Placed {
  readonly id: string;
  readonly name: string;
  readonly what: string;
  /** After the name: "5 nested stages". */
  readonly note: string;
  /** On the lower edge: who drives the scope. */
  readonly foot: string;
  /** The selection is this card or in it. */
  readonly active: boolean;
}

export interface DiagramLine {
  readonly id: string;
  /** What it joins, read to who does not see it: "triage to spec". */
  readonly name: string;
  readonly points: readonly { readonly x: number; readonly y: number }[];
  /** It cannot be chosen: it only joins a stage and its gate. */
  readonly fixed?: boolean;
}

/** A mono letter and a sans letter of the drawing's small type, in its units: text is not measured. */
const MONO = 7.25;
const SANS = 5.9;
const CORNER = 6;

/** `text` cut to what `room` holds, with an ellipsis. */
export function fitted(text: string, room: number, letter = MONO + 0.6) {
  const most = Math.max(1, Math.floor(room / letter));
  return text.length <= most ? text : `${text.slice(0, most - 1)}…`;
}

/** The path of a line of straight parts, its corners rounded. */
export function pathOf(points: DiagramLine["points"]): string {
  const [first, ...rest] = points;
  if (first === undefined) return "";
  let d = `M${first.x} ${first.y}`;
  rest.forEach((point, i) => {
    const next = rest[i + 1];
    const before = points[i] ?? first;
    if (next === undefined) {
      d += `L${point.x} ${point.y}`;
      return;
    }
    const toward = (to: { x: number; y: number }, most: number) => {
      const length = Math.abs(to.x - point.x) + Math.abs(to.y - point.y);
      const by = Math.min(CORNER, length / 2, most) / (length || 1);
      return {
        x: point.x + (to.x - point.x) * by,
        y: point.y + (to.y - point.y) * by,
      };
    };
    const a = toward(before, CORNER);
    const b = toward(next, CORNER);
    d += `L${a.x} ${a.y}Q${point.x} ${point.y} ${b.x} ${b.y}`;
  });
  return d;
}

const pressed = (event: KeyboardEvent, act: () => void) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  act();
};

export function Node(props: {
  readonly node: DiagramNode;
  readonly selected: boolean;
  readonly onSelect: (id: string) => void;
}) {
  const { node, selected, onSelect } = props;
  const { x, y, w, h, counted = false } = node;
  const pill = { w: 76, h: 18 };
  const room = w - 36 - 10 - (counted ? pill.w + 8 : 0);
  const called =
    node.what === node.name ? node.name : `${node.what} ${node.name}`;
  const spoken = [called, node.count, node.markWords]
    .filter((part) => part !== undefined && part !== "")
    .join(", ");
  const select = () => onSelect(node.id);
  return (
    // The words lie on the button and not in it: what it is called is its label, whole and in order.
    // A press on the words is a press on the button under them; the keys are the button's own.
    <g
      className="kit-diagram-node"
      data-hue={node.hue ?? "neutral"}
      data-selected={selected}
      onClick={(event) => {
        event.stopPropagation();
        select();
      }}
    >
      <title>{node.name}</title>
      {/* A button element cannot stand in a drawing, so a group has its role. */}
      <g
        className="kit-diagram-press"
        role="button"
        tabIndex={0}
        aria-label={spoken}
        aria-pressed={selected}
        data-id={node.id}
        onKeyDown={(event) => pressed(event, select)}
      >
        <rect
          className="kit-diagram-halo"
          x={x - 3}
          y={y - 3}
          width={w + 6}
          height={h + 6}
          rx={10}
        />
        <rect
          className="kit-diagram-box"
          x={x}
          y={y}
          width={w}
          height={h}
          rx={8}
        />
      </g>
      <IconAt name={node.icon} x={x + 10} y={y + (h - 16) / 2} />
      <text
        aria-hidden="true"
        className="kit-diagram-name"
        x={x + 36}
        y={y + h / 2}
      >
        {fitted(node.name, room)}
      </text>
      {counted && (
        <>
          <rect
            className="kit-diagram-pill"
            x={x + w - pill.w - 8}
            y={y + (h - pill.h) / 2}
            width={pill.w}
            height={pill.h}
            rx={pill.h / 2}
          />
          <text
            aria-hidden="true"
            className="kit-diagram-count"
            x={x + w - 8 - pill.w / 2}
            y={y + h / 2}
          >
            {node.count ?? ""}
          </text>
        </>
      )}
      {node.mark !== undefined && (
        <rect
          className="kit-diagram-mark"
          data-mark={node.mark}
          x={x + w - 6}
          y={y - 5}
          width={11}
          height={11}
          rx={3.5}
        >
          <title>{node.markWords}</title>
        </rect>
      )}
    </g>
  );
}

export function Card(props: {
  readonly card: DiagramCard;
  readonly selected: boolean;
  readonly onSelect: (id: string) => void;
}) {
  const { card, selected, onSelect } = props;
  const { x, y, w, h } = card;
  const select = () => onSelect(card.id);
  // The name and the note share what is left of the card's first half: the entry is at its middle.
  const room = Math.max(80, w / 2 - 14 - 12 - 32);
  const name = fitted(
    card.name,
    Math.max(room * 0.6, room - card.note.length * SANS),
    MONO,
  );
  const nameW = name.length * MONO;
  const note = fitted(card.note, room - nameW, SANS);
  const headW = 12 + nameW + 8 + note.length * SANS + 12;
  const foot = fitted(card.foot, w - 28 - 24, SANS);
  const footW = 10 + foot.length * SANS + 10;
  return (
    // A press on the words is a press on the button under them; the keys are the button's own.
    <g
      className="kit-diagram-card"
      data-active={card.active}
      onClick={(event) => {
        event.stopPropagation();
        select();
      }}
    >
      {/* A button element cannot stand in a drawing, so a group has its role. */}
      <g
        className="kit-diagram-press"
        role="button"
        tabIndex={0}
        aria-label={`${card.what} ${card.name}, ${card.note.replace(/^· /, "")}`}
        aria-pressed={selected}
        data-id={card.id}
        onKeyDown={(event) => pressed(event, select)}
      >
        <rect
          className="kit-diagram-frame"
          x={x}
          y={y}
          width={w}
          height={h}
          rx={12}
        />
      </g>
      <rect
        className="kit-diagram-tag"
        x={x + 14}
        y={y - 12}
        width={headW}
        height={24}
        rx={12}
      />
      <text
        aria-hidden="true"
        className="kit-diagram-tag-name"
        x={x + 26}
        y={y}
      >
        {name}
      </text>
      <text
        aria-hidden="true"
        className="kit-diagram-tag-note"
        x={x + 26 + nameW + 8}
        y={y}
      >
        {note}
      </text>
      {foot !== "" && (
        <>
          <rect
            className="kit-diagram-tag"
            data-quiet
            x={x + 14}
            y={y + h - 11}
            width={footW}
            height={22}
            rx={11}
          />
          <text
            aria-hidden="true"
            className="kit-diagram-tag-note"
            x={x + 24}
            y={y + h}
          >
            {foot}
          </text>
        </>
      )}
    </g>
  );
}

export function Line(props: {
  readonly line: DiagramLine;
  readonly selected: boolean;
  readonly arrow: string;
  readonly onSelect: (id: string) => void;
}) {
  const { line, selected, arrow, onSelect } = props;
  const d = pathOf(line.points);
  const [first] = line.points;
  const fixed = line.fixed === true;
  return (
    <g
      className="kit-diagram-line"
      data-selected={selected}
      data-fixed={fixed}
      data-id={line.id}
      aria-hidden="true"
      onClick={(event) => {
        if (fixed) return;
        event.stopPropagation();
        onSelect(line.id);
      }}
    >
      <path className="kit-diagram-reach" d={d} />
      <path
        className="kit-diagram-wire"
        d={d}
        markerEnd={`url(#${arrow}-${selected ? "on" : "off"})`}
      />
      {first !== undefined && (
        <circle
          className="kit-diagram-from"
          cx={first.x}
          cy={first.y}
          r={2.6}
        />
      )}
      <title>{line.name}</title>
    </g>
  );
}
