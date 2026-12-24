/**
 * A drawing of boxes and lines on the canvas: the stages of a blueprint, the cards of its scopes
 * and its transitions. It is given every place (it lays nothing out), so the same data is the
 * same picture. Each box and each line can be chosen, a box by the keyboard too; a line is also
 * reached from a list beside the drawing, which the page gives.
 */
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  Card,
  type DiagramCard,
  type DiagramLine,
  type DiagramNode,
  Line,
} from "./diagram-marks.tsx";
import { Node } from "./diagram-node.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./diagram.css";

export type {
  DiagramCard,
  DiagramLine,
  DiagramNode,
  Hue,
} from "./diagram-marks.tsx";

/** The width that sets `--ofs-phone`: under it the canvas is as wide as a phone. */
const PHONE = 640;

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

/** The two heads of an arrow: of a line, and of the line that is chosen. */
const Arrows = ({ id }: { readonly id: string }) => (
  <defs>
    {(["off", "on"] as const).map((state) => (
      <marker
        key={state}
        id={`${id}-${state}`}
        className="kit-diagram-arrow"
        data-selected={state === "on"}
        markerWidth="7"
        markerHeight="8"
        markerUnits="userSpaceOnUse"
        refX="6.5"
        refY="3.6"
        orient="auto"
      >
        <path d="M0 0 6.5 3.6 0 7.2z" />
      </marker>
    ))}
  </defs>
);

/** What floats over the canvas: the design's controls, the page's own, and the size. */
function Controls(props: {
  readonly zoom: number;
  readonly onStep: (by: 1 | -1) => void;
  readonly onFit: () => void;
  readonly corner: ReactNode;
  readonly foot: string | undefined;
}) {
  const { zoom } = props;
  return (
    <>
      <div className="kit-diagram-float" data-at="start">
        <Later label="Map" icon="map" />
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
      {props.foot !== undefined && (
        <p className="kit-diagram-float kit-diagram-said" data-at="foot">
          <Icon name="lock" />
          {props.foot}
        </p>
      )}
      <div className="kit-diagram-float kit-diagram-zoom" data-at="bottom">
        <button
          type="button"
          className="kit-diagram-round"
          aria-label="Zoom out"
          disabled={zoom <= (STEPS[0] ?? 0)}
          onClick={() => props.onStep(-1)}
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
          onClick={() => props.onStep(1)}
        >
          <Icon name="add" />
        </button>
        <button
          type="button"
          className="kit-diagram-round"
          aria-label="Fit to the window"
          onClick={props.onFit}
        >
          <Icon name="fit" />
        </button>
      </div>
    </>
  );
}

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
  /** Under the canvas at its lower left: what the page says about the whole drawing. */
  readonly foot?: string;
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
  // A phone shows a part of the drawing, so it opens at the first box and not at an empty corner.
  useEffect(() => {
    if (window.innerWidth >= PHONE) return;
    area.current
      ?.querySelector(".kit-diagram-node")
      ?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, []);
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
      {/* A press on the canvas lets go of what is chosen; Escape is the key for it, which the page hears. */}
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
          <Arrows id={arrow} />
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
      <Controls
        zoom={zoom}
        onStep={step}
        onFit={fit}
        corner={props.corner}
        foot={props.foot}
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
