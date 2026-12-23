/**
 * A drawing of boxes and lines on the canvas: the stages of a blueprint, the cards of its scopes
 * and its transitions. It is given every place (it lays nothing out), so the same data is the
 * same picture. Each box and each line can be chosen, a box by the keyboard too; a line is also
 * reached from a list beside the drawing, which the page gives.
 */
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Icon, IconAt, type IconName } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./diagram.css";

/** A tint for the icon of a stage. It only helps to tell stages apart: the name says which it is. */
export type Hue = "triage" | "spec" | "implement" | "security" | "neutral";

/** What stands at a stage now: a task that runs, or one that waits on a person. */
export type NodeMark = "run" | "warn";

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

function Node(props: {
  readonly node: DiagramNode;
  readonly selected: boolean;
  readonly onSelect: (id: string) => void;
}) {
  const { node, selected, onSelect } = props;
  const { x, y, w, h, counted = false } = node;
  const pill = { w: 62, h: 18 };
  const room = w - 36 - 10 - (counted ? pill.w + 8 : 0);
  const called =
    node.what === node.name ? node.name : `${node.what} ${node.name}`;
  const spoken = [called, node.count, node.markWords]
    .filter((part) => part !== undefined && part !== "")
    .join(", ");
  const select = () => onSelect(node.id);
  return (
    // The words lie on the button and not in it: what it is called is its label, whole and in order.
    // biome-ignore lint/a11y/noStaticElementInteractions: the press on the words is the button's
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are the button's, which is in it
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
      {/* biome-ignore lint/a11y/useSemanticElements: a button cannot stand in a drawing */}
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

function Card(props: {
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
    // biome-ignore lint/a11y/noStaticElementInteractions: the press on the words is the button's
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are the button's, which is in it
    <g
      className="kit-diagram-card"
      data-active={card.active}
      onClick={(event) => {
        event.stopPropagation();
        select();
      }}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a button cannot stand in a drawing */}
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

function Line(props: {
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

const STEPS = [25, 50, 75, 100, 125, 150, 200];

/** A control that floats over the canvas and is not built yet. */
const Later = (props: { readonly label: string; readonly icon: IconName }) => (
  <Tooltip text="Not built yet">
    <button
      type="button"
      className="kit-diagram-button"
      aria-disabled
      aria-label={`${props.label}: not built yet`}
    >
      <Icon name={props.icon} />
    </button>
  </Tooltip>
);

export function Diagram(props: {
  /** What is drawn, as its accessible name. */
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly cards: readonly DiagramCard[];
  readonly nodes: readonly DiagramNode[];
  readonly lines: readonly DiagramLine[];
  readonly selected: string | undefined;
  /** A box, a card or a line was chosen; with nothing, the canvas itself. */
  readonly onSelect: (id: string | undefined) => void;
  /** Over the canvas at its upper right: the way back to a panel that is closed. */
  readonly corner?: ReactNode;
}) {
  const { label, width, height, cards, nodes, lines, selected, onSelect } =
    props;
  const [zoom, setZoom] = useState(100);
  const area = useRef<HTMLDivElement>(null);
  const arrow = useId();
  const step = (by: 1 | -1) =>
    setZoom((now) => {
      const next =
        by > 0
          ? STEPS.find((value) => value > now)
          : STEPS.findLast((value) => value < now);
      return next ?? now;
    });
  const fit = () => {
    const box = area.current;
    if (box === null || width === 0 || height === 0) return;
    const style = getComputedStyle(box);
    const across =
      box.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    const down =
      box.clientHeight -
      Number.parseFloat(style.paddingTop) -
      Number.parseFloat(style.paddingBottom);
    const share = Math.min(across / width, down / height);
    setZoom(Math.floor(Math.min(200, Math.max(25, share * 100))));
  };
  // What is chosen from a list beside the drawing is brought into view.
  useEffect(() => {
    if (selected === undefined) return;
    const chosen = [
      ...(area.current?.querySelectorAll("[data-id]") ?? []),
    ].find((element) => element.getAttribute("data-id") === selected);
    chosen?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [selected]);
  const scale = zoom / 100;
  return (
    <div className="kit-diagram">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a click on the canvas lets go of what is chosen, as Escape does */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape is the key for it, and the page listens for it */}
      <div
        ref={area}
        className="kit-diagram-area"
        onClick={() => onSelect(undefined)}
      >
        <svg
          className="kit-diagram-drawing"
          role="group"
          aria-label={label}
          width={width * scale}
          height={height * scale}
          viewBox={`0 0 ${width} ${height}`}
        >
          <defs>
            {(["off", "on"] as const).map((state) => (
              <marker
                key={state}
                id={`${arrow}-${state}`}
                className="kit-diagram-arrow"
                data-selected={state === "on"}
                markerWidth="10"
                markerHeight="10"
                markerUnits="userSpaceOnUse"
                refX="9"
                refY="4.5"
                orient="auto"
              >
                <path d="M0 0 9 4.5 0 9z" />
              </marker>
            ))}
          </defs>
          {cards.map((card) => (
            <Card
              key={card.id}
              card={card}
              selected={card.id === selected}
              onSelect={onSelect}
            />
          ))}
          {lines.map((line) => (
            <Line
              key={line.id}
              line={line}
              arrow={arrow}
              selected={line.id === selected}
              onSelect={onSelect}
            />
          ))}
          {nodes.map((node) => (
            <Node
              key={node.id}
              node={node}
              selected={node.id === selected}
              onSelect={onSelect}
            />
          ))}
        </svg>
      </div>
      <div className="kit-diagram-float" data-at="start">
        <Later label="Map" icon="map" />
        <Later label="Tour" icon="help" />
      </div>
      <div className="kit-diagram-float kit-diagram-views" data-at="top">
        <span className="kit-diagram-view" aria-current="true">
          <Icon name="pointer" />
          Diagram
        </span>
        <Tooltip text="Not built yet">
          <button
            type="button"
            className="kit-diagram-view"
            aria-disabled
            aria-label="Code: not built yet"
          >
            <Icon name="code" />
          </button>
        </Tooltip>
      </div>
      {props.corner !== undefined && (
        <div className="kit-diagram-float" data-at="end">
          {props.corner}
        </div>
      )}
      <div className="kit-diagram-float kit-diagram-zoom" data-at="bottom">
        <button
          type="button"
          className="kit-diagram-round"
          aria-label="Zoom out"
          disabled={zoom <= (STEPS[0] ?? 0)}
          onClick={() => step(-1)}
        >
          <Icon name="less" />
        </button>
        <output className="kit-diagram-scale" aria-label="Zoom">
          {zoom}%
        </output>
        <button
          type="button"
          className="kit-diagram-round"
          aria-label="Zoom in"
          disabled={zoom >= (STEPS.at(-1) ?? 0)}
          onClick={() => step(1)}
        >
          <Icon name="add" />
        </button>
        <button
          type="button"
          className="kit-diagram-round"
          aria-label="Fit to the window"
          onClick={fit}
        >
          <Icon name="fit" />
        </button>
      </div>
    </div>
  );
}

/** The button that floats over the canvas, for the page: it opens a panel that was closed. */
export const DiagramButton = (props: {
  readonly label: string;
  readonly icon: IconName;
  readonly onClick: () => void;
}) => (
  <Tooltip text={props.label}>
    <button
      type="button"
      className="kit-diagram-button"
      aria-label={props.label}
      onClick={props.onClick}
    >
      <Icon name={props.icon} />
    </button>
  </Tooltip>
);
