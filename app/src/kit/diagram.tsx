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

const STEPS = [25, 50, 75, 100, 125, 150, 200];
/** The smallest a drawing is made so that all of it is seen, and that its width is at first. */
const LEAST = 10;
const FIRST = 75;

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

/** What is left of a length without the space at its two sides. */
const without = (whole: number, ...sides: string[]) =>
  sides.reduce((rest, side) => rest - (Number.parseFloat(side) || 0), whole);

/** The room of the canvas inside its own space, across and down. */
function roomOf(area: HTMLElement) {
  const style = getComputedStyle(area);
  return {
    across: without(area.clientWidth, style.paddingLeft, style.paddingRight),
    down: without(area.clientHeight, style.paddingTop, style.paddingBottom),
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
  /** As a person set it; until then the drawing is as large as its width has room for. */
  const [set, setZoom] = useState<number>();
  const [first, setFirst] = useState(100);
  const area = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const id = useId();
  const zoom = set ?? first;
  useEffect(() => {
    const box = area.current;
    if (box === null) return;
    const measure = () => {
      const { across } = roomOf(box);
      // Not measured, as in a window that is not there yet.
      if (across > 0) setFirst(share(across, width, FIRST, 100));
    };
    measure();
    if (!("ResizeObserver" in window)) return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(box);
    return () => sizes.disconnect();
  }, [width]);
  const fit = () => {
    if (area.current === null) return;
    const { across, down } = roomOf(area.current);
    setZoom(
      Math.min(
        share(across, width, LEAST, 200),
        share(down, height, LEAST, 200),
      ),
    );
  };
  // What is chosen from a list beside the drawing is brought into view.
  useEffect(() => {
    if (selected === undefined || area.current === null) return;
    drawnWith(selected, area.current)?.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
    });
  }, [selected]);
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
      <Zoom zoom={zoom} onZoom={setZoom} onFit={fit} />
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
