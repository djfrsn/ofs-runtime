/**
 * A drawing of cards and lines on the canvas: the stages of a blueprint and the ways between them.
 * It is given every place (it lays nothing out), so the same data is the same picture. Each card
 * can be chosen, by a press and by the keyboard; the lines are for the eye, and a list beside the
 * drawing, which the page gives, says what each is.
 */
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Switch } from "./choice.tsx";
import { type DiagramLine, type DiagramNode, Lines } from "./diagram-marks.tsx";
import { Group } from "./diagram-group.tsx";
import { Frame, Node } from "./diagram-node.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./diagram.css";

export type { DiagramLine, DiagramNode, Hue } from "./diagram-marks.tsx";

/** From 40 to 150 per cent, by ten. */
const STEPS = Array.from({ length: 12 }, (_, at) => 40 + 10 * at);
/** The smallest a drawing is made so that all of it is seen, and that its cards are at first. */
const LEAST = 10;
const FIRST = 75;
/** What Fit leaves free over the drawing and under it. */
const FITTED = 8;

const Round = (props: {
  readonly label: string;
  readonly icon: IconName;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) => (
  <button
    type="button"
    className="kit-diagram-round"
    aria-label={props.label}
    disabled={props.disabled ?? false}
    onClick={props.onClick}
  >
    <Icon name={props.icon} />
  </button>
);

const Zoom = (props: {
  readonly zoom: number;
  readonly onZoom: (zoom: number) => void;
  readonly onFit: () => void;
}) => {
  const { zoom, onZoom } = props;
  const smaller = STEPS.findLast((step) => step < zoom);
  const larger = STEPS.find((step) => step > zoom);
  return (
    <div className="kit-diagram-float" data-at="foot">
      <Round
        label="Zoom out"
        icon="less"
        disabled={smaller === undefined}
        onClick={() => onZoom(smaller ?? zoom)}
      />
      <output className="kit-diagram-scale" aria-label="Zoom">
        {zoom}%
      </output>
      <Round
        label="Zoom in"
        icon="add"
        disabled={larger === undefined}
        onClick={() => onZoom(larger ?? zoom)}
      />
      <Round label="Fit to the window" icon="fit" onClick={props.onFit} />
    </div>
  );
};

/** How wide the canvas is between the space at its two sides. */
function acrossOf(area: HTMLElement): number {
  const { paddingLeft, paddingRight } = getComputedStyle(area);
  return [paddingLeft, paddingRight].reduce(
    (rest, side) => rest - (Number.parseFloat(side) || 0),
    area.clientWidth,
  );
}

/** From the first card to the last, across: what is seen at first, whatever lines are beside it. */
function cardsOf(nodes: readonly DiagramNode[], width: number) {
  if (nodes.length === 0) return { from: 0, to: width };
  return {
    from: Math.min(...nodes.map((node) => node.x)),
    to: Math.max(...nodes.map((node) => node.x + node.w)),
  };
}

/** How large a drawing of `whole` is in a room of `part`, in per cent. */
const share = (part: number, whole: number, least: number, most: number) =>
  Math.floor(Math.min(most, Math.max(least, (100 * part) / whole)));

const drawnWith = (id: string, within: ParentNode) =>
  [...within.querySelectorAll<HTMLElement>("[data-id]")].find(
    (element) => element.dataset["id"] === id,
  );

/** Puts the focus on what is drawn with this id, when a list beside the drawing had it. */
export const focusDrawn = (id: string) =>
  drawnWith(id, document)?.focus({ preventScroll: true });

/** Whether it belongs to a drawing: the words of a card's marks do, which the focus shows. */
export const inDrawing = (element: Element) =>
  element.closest(".kit-diagram") !== null;

/** What is over the lines, in the order the keyboard comes to it. */
const Nodes = (props: {
  readonly nodes: readonly DiagramNode[];
  readonly over: RefObject<HTMLElement | null>;
  readonly selected: string | undefined;
  readonly onSelect: (id: string) => void;
  readonly onToggle?: (id: string) => void;
}) =>
  props.nodes.map((node) =>
    node.drawn === "group" ? (
      <Group
        key={node.id}
        node={node}
        over={props.over}
        onToggle={props.onToggle}
      />
    ) : (
      <Node
        key={node.id}
        node={node}
        over={props.over}
        selected={node.id === props.selected}
        onSelect={props.onSelect}
        onToggle={props.onToggle}
      />
    ),
  );

export function Diagram(props: {
  /** What is drawn, as its accessible name. */
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly DiagramNode[];
  readonly lines: readonly DiagramLine[];
  /** Over some of the nodes, each where it is given. */
  readonly headings?: readonly {
    readonly x: number;
    readonly y: number;
    readonly text: string;
  }[];
  readonly selected: string | undefined;
  /** A card was chosen; with nothing, the canvas itself. */
  readonly onSelect: (id: string | undefined) => void;
  /** Whether what a scope or a group holds is drawn was changed. */
  readonly onToggle?: (id: string) => void;
  /** The switch over the drawing: whether every way is drawn. */
  readonly all?:
    | { readonly on: boolean; readonly onChange: (on: boolean) => void }
    | undefined;
  /** Over the canvas at its upper right: the way back to a panel that is closed. */
  readonly corner?: ReactNode;
}) {
  const { label, width, height, nodes, selected, onSelect, all } = props;
  /** As a person set it; until then the drawing is as large as its cards have room for. */
  const [set, setSet] = useState<{ zoom: number; fitted: boolean }>();
  /** How wide the canvas is; 0 while it is not measured, as in a window that is not there yet. */
  const [across, setAcross] = useState(0);
  const area = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const id = useId();
  const { from, to } = cardsOf(nodes, width);
  const first = across > 0 ? share(across, to - from, FIRST, 100) : 100;
  const zoom = set?.zoom ?? first;
  useEffect(() => {
    const box = area.current;
    if (box === null) return;
    const measure = () => setAcross(acrossOf(box));
    measure();
    if (!("ResizeObserver" in window)) return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(box);
    return () => sizes.disconnect();
  }, []);
  // Where the lines beside the cards have no room, the canvas begins with the cards in its middle;
  // where the cards have none either, with the first of them at its left.
  const untouched = set === undefined;
  useLayoutEffect(() => {
    if (!untouched || area.current === null || across === 0) return;
    const free = across - ((to - from) * first) / 100;
    area.current.scrollLeft = (from * first) / 100 - Math.max(0, free / 2);
  }, [untouched, across, from, to, first]);
  const fit = () => {
    if (area.current === null) return;
    const down = area.current.clientHeight - 2 * FITTED;
    setSet({
      zoom: Math.min(
        share(acrossOf(area.current), width, LEAST, 100),
        share(down, height, LEAST, 100),
      ),
      fitted: true,
    });
  };
  // What is chosen from a list beside the drawing is brought into view, also when the canvas has
  // become narrower or wider: the effect above put it at its beginning then.
  useEffect(() => {
    if (selected === undefined || area.current === null) return;
    drawnWith(selected, area.current)?.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
    });
  }, [selected, across]);
  const scale = zoom / 100;
  return (
    <div className="kit-diagram">
      {all !== undefined && (
        <div className="kit-diagram-float" data-at="start">
          <Switch
            label="Show all routes"
            checked={all.on}
            onChange={(event) => all.onChange(event.target.checked)}
          />
        </div>
      )}
      {/* A press on the canvas lets go of what is chosen; Escape is the key for it, which the page hears. */}
      <div
        ref={area}
        className="kit-diagram-area"
        data-fitted={set?.fitted === true}
        onClick={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest("button") === null
          )
            onSelect(undefined);
        }}
      >
        <div
          className="kit-diagram-sheet"
          style={{ width: width * scale, height: height * scale }}
        >
          <div
            className="kit-diagram-drawing"
            role="group"
            aria-label={label}
            style={{ width, height, transform: `scale(${scale})` }}
          >
            {nodes
              .filter(
                ({ drawn, open }) =>
                  drawn === "box" || (drawn === "group" && open === true),
              )
              .map((node) => (
                <Frame
                  key={node.id}
                  node={node}
                  over={over}
                  selected={node.id === selected}
                />
              ))}
            <Lines id={id} width={width} height={height} lines={props.lines} />
            {(props.headings ?? []).map(({ x, y, text }) => (
              <span
                key={`${x} ${y}`}
                className="kit-diagram-heading"
                style={{ left: x, top: y }}
              >
                {text}
              </span>
            ))}
            <Nodes {...props} over={over} />
          </div>
        </div>
      </div>
      <div ref={over} />
      {props.corner !== undefined && (
        <div className="kit-diagram-corner">{props.corner}</div>
      )}
      <Zoom
        zoom={zoom}
        onZoom={(next) => setSet({ zoom: next, fitted: false })}
        onFit={fit}
      />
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
