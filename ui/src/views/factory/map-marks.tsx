/**
 * The marks of the diagram that are not buttons: the transitions with their arrows and condition
 * labels, `start` and `end`, the text drawn in each box, and the live count on a box. All of it is
 * hidden from a screen reader; the boxes' names and the list under the diagram carry the words.
 */
import { cx } from "../../kit/cx.ts";
import type { LayoutEdge, LayoutNode, LayoutPoint } from "./layout/geometry.ts";

/** `M x y L x y …` for a polyline. */
function polyline(points: readonly LayoutPoint[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
}

const ARROW = "map-arrow";
const ARROW_BACK = "map-arrow-back";

function Arrow(props: { readonly id: string; readonly back: boolean }) {
  return (
    <marker
      id={props.id}
      markerWidth={9}
      markerHeight={9}
      refX={8}
      refY={4.5}
      orient="auto"
      markerUnits="userSpaceOnUse"
    >
      <path
        d="M 0 0.8 L 8.4 4.5 L 0 8.2 z"
        className={props.back ? "fill-muted" : "fill-line-strong"}
      />
    </marker>
  );
}

function EdgeLabel(props: { readonly edge: LayoutEdge }) {
  const { label, back } = props.edge;
  if (label === undefined) return null;
  return (
    <g data-slot="map-when" data-back={back ? "true" : undefined}>
      <rect
        x={label.x}
        y={label.y}
        width={label.w}
        height={label.h}
        className={cx(
          "fill-surface stroke-line [rx:var(--ofs-diagram-label-radius)] [stroke-width:var(--ofs-diagram-box-width)]",
          back && "[stroke-dasharray:3_2]",
        )}
      />
      <text
        x={label.x + label.w / 2}
        y={label.y + label.h / 2 + 4}
        textAnchor="middle"
        className="fill-ink-2 text-[length:var(--ofs-diagram-line-size)]"
      >
        {label.text}
      </text>
    </g>
  );
}

/** Every transition, then every condition label above the lines. */
export function MapEdges(props: { readonly edges: readonly LayoutEdge[] }) {
  return (
    <g data-slot="map-edges" aria-hidden="true">
      <defs>
        <Arrow id={ARROW} back={false} />
        <Arrow id={ARROW_BACK} back />
      </defs>
      {props.edges.map((edge) => (
        <path
          key={edge.id}
          d={polyline(edge.points)}
          data-slot="map-edge"
          data-back={edge.back ? "true" : undefined}
          markerEnd={`url(#${edge.back ? ARROW_BACK : ARROW})`}
          className={cx(
            "fill-none [stroke-width:var(--ofs-diagram-edge-width)]",
            edge.back
              ? "stroke-muted [stroke-dasharray:5_3]"
              : "stroke-line-strong",
          )}
        />
      ))}
      {props.edges.map((edge) => (
        <EdgeLabel key={edge.id} edge={edge} />
      ))}
    </g>
  );
}

/** `start` or `end`: a rounded box with its word. */
export function Terminal(props: { readonly node: LayoutNode }) {
  const { node } = props;
  return (
    <g data-slot="map-term" data-kind={node.kind} aria-hidden="true">
      <rect
        x={node.x}
        y={node.y}
        width={node.w}
        height={node.h}
        rx={node.h / 2}
        className="fill-surface-alt stroke-line-strong [stroke-width:var(--ofs-diagram-box-width)]"
      />
      <text
        x={node.x + node.w / 2}
        y={node.y + node.h / 2 + 4}
        textAnchor="middle"
        className="fill-muted font-mono text-[length:var(--ofs-diagram-term-size)]"
      >
        {node.label}
      </text>
    </g>
  );
}

/** The name and the lines drawn in a box; a scope's box has them in its header. */
export function DrawnText(props: {
  readonly node: LayoutNode;
  readonly lines: readonly string[];
}) {
  const { node, lines } = props;
  const scope = node.kind === "scope";
  const lineY = (i: number): number => {
    if (scope) return i === 0 ? 16 : 30;
    return i === 0 ? 21 : 24 + i * 12;
  };
  // Each line has its own height in the box, which is what tells the lines apart.
  const rows = lines.map((text, i) => ({ text, y: lineY(i), name: i === 0 }));
  return (
    <g data-slot="map-text">
      {rows.map((row) => (
        <text
          key={row.y}
          x={node.x + 13}
          y={node.y + row.y}
          className={
            row.name
              ? "fill-ink font-mono font-semibold text-[length:var(--ofs-diagram-name-size)]"
              : "fill-muted text-[length:var(--ofs-diagram-line-size)]"
          }
        >
          {row.text}
        </text>
      ))}
    </g>
  );
}

/** The number of tasks at a stage now, on its box's corner; nothing when there are none. */
export function StageCount(props: {
  readonly node: LayoutNode;
  readonly here: number;
}) {
  const { node, here } = props;
  if (here === 0) return null;
  const cx0 = node.x + node.w - 16;
  return (
    <g data-slot="map-count" data-stage={node.id}>
      <circle cx={cx0} cy={node.y + 16} r={11} className="fill-accent" />
      <text
        x={cx0}
        y={node.y + 20}
        textAnchor="middle"
        className="fill-on-accent font-bold text-[length:var(--ofs-diagram-count-size)]"
      >
        {here}
      </text>
    </g>
  );
}
