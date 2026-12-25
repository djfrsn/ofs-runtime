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
  | "ok"
  | "gate"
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
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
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
  /** A gate is a pill with the words "Human gate"; anything else a box. */
  readonly drawn?: "box" | "pill";
  /** A second, quiet line under the name: who orchestrates, on the blueprint's own Start. */
  readonly note?: string | undefined;
  /** Off the way that is chosen: drawn fainter. It can still be chosen. */
  readonly faded?: boolean;
  /** Said after its name where two boxes have one name: "in work". */
  readonly where?: string | undefined;
  /** The checkpoints a task comes to when it leaves here, by name. */
  readonly checkpoints?: readonly string[] | undefined;
}

/** A card around the boxes of a scope, with its name on its upper edge and a line on its lower. */
export interface DiagramCard extends Placed {
  readonly id: string;
  readonly name: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  readonly what: string;
  /** After the name: "5 nested stages". */
  readonly note: string;
  /** On the lower edge: who drives the scope. */
  readonly foot: string;
  /** The selection is this card or in it. */
  readonly active: boolean;
  readonly faded?: boolean;
  /** The checkpoints a task comes to when the scope has ended, by name. */
  readonly checkpoints?: readonly string[] | undefined;
}

export interface DiagramLine {
  readonly id: string;
  /** What it joins, read to who does not see it: "triage to spec". */
  readonly name: string;
  /** The same by identifiers, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  readonly points: readonly { readonly x: number; readonly y: number }[];
  /** It cannot be chosen: it only joins a stage and its gate. */
  readonly fixed?: boolean;
  /** Off the way that is chosen: drawn fainter. */
  readonly faded?: boolean;
  /** A part of the way that is chosen, though not the transition itself: the gate's link on it. */
  readonly lit?: boolean;
}

/** A mono letter and a sans letter of the drawing's small type, in its units: text is not measured. */
export const MONO = 7.25;
export const SANS = 5.9;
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

export const pressed = (event: KeyboardEvent, act: () => void) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  act();
};

/** An icon of the kit at another size than its own 16, at a place in the drawing. */
export const Small = (props: {
  readonly name: IconName;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}) => (
  <g
    className="kit-diagram-small"
    transform={`translate(${props.x} ${props.y}) scale(${props.size / 16})`}
  >
    <IconAt name={props.name} x={0} y={0} />
  </g>
);

/** The checkpoints in words, for the name of what they are at; nothing without any. */
export const checkpointWords = (names: readonly string[] = []) =>
  names.length === 0
    ? undefined
    : `${names.length === 1 ? "checkpoint" : "checkpoints"} ${names.join(", ")}`;

/** Before the name on the tag of a checkpoint: its flag, with the space on both sides. */
const FLAG = 20;

/**
 * The mark of a checkpoint: a small tag with a flag and its name on the lower edge of what a task
 * leaves by there. What it is at says it too (`checkpointWords`), so it is not read by itself.
 */
export function CheckpointTag(props: {
  readonly names: readonly string[] | undefined;
  /** The space it may take on the edge: where that begins, and how wide it is. */
  readonly x: number;
  readonly room: number;
  /** The edge. */
  readonly y: number;
  /** In the middle of its space, or at the start of it. */
  readonly at: "middle" | "start";
}) {
  const { names = [], x, room, y, at } = props;
  const [first, ...others] = names;
  if (first === undefined) return null;
  const more = others.length === 0 ? "" : ` +${others.length}`;
  const name = fitted(first, room - FLAG - 12 - more.length * SANS, SANS);
  const width = FLAG + (name.length + more.length) * SANS + 12;
  const from = at === "middle" ? x + (room - width) / 2 : x;
  return (
    <g className="kit-diagram-checkpoint">
      <title>{checkpointWords(names)}</title>
      <rect x={from} y={y - 8} width={width} height={16} rx={8} />
      <Small name="flag" x={from + 7} y={y - 5} size={10} />
      <text aria-hidden="true" x={from + FLAG} y={y}>
        {name + more}
      </text>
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
  // The layout made the card wide enough for its name (`tagWidth`), so only a very long one is cut.
  const room = Math.max(80, w - 28 - 70);
  const name = fitted(card.name, room - card.note.length * SANS, MONO);
  const nameW = name.length * MONO;
  const note = card.note;
  const headW = 30 + nameW + 6 + note.length * SANS + 24;
  const foot = fitted(card.foot, w - 28 - 42, SANS);
  const footW = 28 + foot.length * SANS + 10;
  // Clear of the point in the middle of the edge, where the line that goes on begins.
  const besideFoot = Math.max(foot === "" ? 14 : footW + 22, w / 2 + 10);
  const spoken = [
    `${card.what} ${card.name}`,
    card.note.replace(/^· /, ""),
    checkpointWords(card.checkpoints),
  ].filter((part) => part !== undefined);
  return (
    // A press on the words is a press on the button under them; the keys are the button's own.
    <g
      className="kit-diagram-card"
      data-active={card.active}
      data-faded={card.faded === true}
      onClick={(event) => {
        event.stopPropagation();
        select();
      }}
    >
      <title>{card.known ?? card.name}</title>
      {/* A button element cannot stand in a drawing, so a group has its role. */}
      <g
        className="kit-diagram-press"
        role="button"
        tabIndex={0}
        aria-label={spoken.join(", ")}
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
        x={x + 44}
        y={y}
      >
        {name}
      </text>
      <text
        aria-hidden="true"
        className="kit-diagram-tag-note"
        x={x + 44 + nameW + 6}
        y={y}
      >
        {note}
      </text>
      <Small name="blueprint" x={x + 25} y={y - 6.5} size={13} />
      <Small name="outside" x={x + 14 + headW - 22} y={y - 6} size={12} />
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
          <Small name="worker" x={x + 24} y={y + h - 6} size={12} />
          <text
            aria-hidden="true"
            className="kit-diagram-tag-note"
            x={x + 42}
            y={y + h}
          >
            {foot}
          </text>
        </>
      )}
      <CheckpointTag
        names={card.checkpoints}
        x={x + besideFoot}
        room={w - besideFoot - 14}
        y={y + h}
        at="start"
      />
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
      data-faded={line.faded === true}
      data-lit={line.lit === true}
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
        markerEnd={`url(#${arrow}-${selected || line.lit === true ? "on" : "off"})`}
      />
      {first !== undefined && (
        <circle
          className="kit-diagram-from"
          cx={first.x}
          cy={first.y}
          r={2.6}
        />
      )}
      <title>{line.known ?? line.name}</title>
    </g>
  );
}
