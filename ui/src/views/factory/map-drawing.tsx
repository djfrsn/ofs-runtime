/**
 * The diagram: SVG drawn by React from the computed layout, never from markup. Scope containers
 * first, then the transitions, then the boxes, then their text and the live counts above them, so
 * a line never hides a name and the text never swallows a click.
 *
 * Every stage box is a button: Tab reaches it, Enter or Space (or a click) opens its definition.
 * Its whole name is its `aria-label`, which starts with what the box shows and then says what the
 * box had to clip, every transition out of it, and how many tasks are there now. The drawn text,
 * the lines and the counts are hidden from a screen reader: the label and the list under the
 * diagram say all of it.
 */
import type { KeyboardEvent } from "react";
import type { MapStageView } from "../../../../src/ui/server/api-types.ts";
import { cx } from "../../kit/cx.ts";
import { DrawnText, MapEdges, StageCount, Terminal } from "./map-marks.tsx";
import {
  clip,
  type GraphLayout,
  type LayoutNode,
  METRICS,
} from "./layout/geometry.ts";
import { liveLabel, stageLabel } from "./words.ts";

/**
 * The text drawn in a box: the stage's name and, under it, what it runs on, each clipped to the
 * width of the box (the layout sized the box from the same strings, so little is ever cut).
 */
function nodeLines(node: LayoutNode): string[] {
  const fits = (charWidth: number) =>
    Math.max(8, Math.floor((node.w - 26) / charWidth));
  const name = clip(node.label, fits(METRICS.charW));
  // A scope's box holds its whole scope, so only its header carries text: the name and one line.
  return node.kind === "scope"
    ? [name, clip(node.lines.join(" · "), fits(METRICS.lineCharW))]
    : [name, ...node.lines.map((line) => clip(line, fits(METRICS.lineCharW)))];
}

/** What the drawing needs to know about the page around it. */
export interface DrawingState {
  readonly stages: ReadonlyMap<string, MapStageView>;
  /** Tasks at each stage now. */
  readonly here: ReadonlyMap<string, number>;
  readonly selected: string | null;
  readonly onOpen: (stage: string) => void;
  /** Keeps each box, so closing a stage gives the keyboard back to it. */
  readonly keepBox: (stage: string, box: SVGGElement | null) => void;
}

function boxStroke(selected: boolean, busy: boolean): string {
  if (selected)
    return "stroke-ink [stroke-width:var(--ofs-diagram-selected-width)]";
  if (busy) return "stroke-accent [stroke-width:var(--ofs-diagram-busy-width)]";
  return "stroke-line-strong [stroke-width:var(--ofs-diagram-box-width)] group-hover:stroke-ink-2";
}

function StageBox(props: {
  readonly node: LayoutNode;
  readonly state: DrawingState;
}) {
  const { node, state } = props;
  const scope = node.kind === "scope";
  const here = state.here.get(node.id) ?? 0;
  const selected = state.selected === node.id;
  const label = liveLabel(
    stageLabel(nodeLines(node), state.stages.get(node.id)),
    here,
  );
  const onKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    state.onOpen(node.id);
  };
  return (
    <g
      ref={(box) => state.keepBox(node.id, box)}
      role="button"
      tabIndex={0}
      aria-label={label}
      data-slot="map-node"
      data-stage={node.id}
      data-kind={node.kind}
      data-selected={selected ? "true" : undefined}
      data-busy={here > 0 ? "true" : undefined}
      onClick={() => state.onOpen(node.id)}
      onKeyDown={onKeyDown}
      className="group cursor-pointer outline-none"
    >
      <rect
        x={node.x}
        y={node.y}
        width={node.w}
        height={node.h}
        data-slot="map-box"
        className={cx(
          "[rx:var(--ofs-diagram-box-radius)] group-focus-visible:stroke-focus group-focus-visible:[stroke-width:var(--ofs-diagram-focus-width)]",
          scope ? "fill-transparent [stroke-dasharray:4_3]" : "fill-surface",
          boxStroke(selected, here > 0),
        )}
      />
      {scope ? (
        <rect
          x={node.x}
          y={node.y}
          width={node.w}
          height={METRICS.scopeHeadH}
          data-slot="map-box-head"
          className="fill-surface-alt stroke-line-strong [rx:var(--ofs-diagram-box-radius)] [stroke-width:var(--ofs-diagram-box-width)]"
        />
      ) : null}
    </g>
  );
}

export function MapDrawing(props: {
  readonly layout: GraphLayout;
  readonly label: string;
  readonly scale: number;
  readonly state: DrawingState;
}) {
  const { layout, state } = props;
  const stages = layout.nodes.filter(
    (n) => n.kind === "leaf" || n.kind === "scope",
  );
  return (
    <svg
      data-slot="map-svg"
      role="group"
      aria-label={props.label}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={Math.round(layout.width * props.scale)}
      height={Math.round(layout.height * props.scale)}
      className="block"
    >
      <g data-slot="map-scopes">
        {stages
          .filter((n) => n.kind === "scope")
          .map((node) => (
            <StageBox key={node.id} node={node} state={state} />
          ))}
      </g>
      <MapEdges edges={layout.edges} />
      <g data-slot="map-nodes">
        {layout.nodes.map((node) =>
          node.kind === "leaf" ? (
            <StageBox key={node.id} node={node} state={state} />
          ) : node.kind === "scope" ? null : (
            <Terminal key={node.id} node={node} />
          ),
        )}
      </g>
      <g
        data-slot="map-labels"
        aria-hidden="true"
        className="pointer-events-none"
      >
        {stages.map((node) => (
          <DrawnText key={node.id} node={node} lines={nodeLines(node)} />
        ))}
      </g>
      <g
        data-slot="map-counts"
        aria-hidden="true"
        className="pointer-events-none"
      >
        {stages.map((node) => (
          <StageCount
            key={node.id}
            node={node}
            here={state.here.get(node.id) ?? 0}
          />
        ))}
      </g>
    </svg>
  );
}
