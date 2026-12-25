/**
 * One thing of the drawing that can be chosen and is not a scope: a stage as a box with its icon
 * on a tile, its name and how many tasks; a gate as a pill; a start or an end as a narrower box.
 */
import {
  CheckpointTag,
  checkpointWords,
  type DiagramNode,
  fitted,
  MONO,
  pressed,
  SANS,
  Small,
} from "./diagram-marks.tsx";

/** The pill of a count: as wide as its words, which are counted and not measured. */
const countWidth = (words: string) => Math.round(16 + words.length * 5.6);

function Words({
  node,
  room,
}: {
  readonly node: DiagramNode;
  readonly room: number;
}) {
  const { x, y, h } = node;
  if (node.drawn === "pill")
    return (
      <>
        <circle
          className="kit-diagram-tile"
          cx={x + 15}
          cy={y + h / 2}
          r={10}
        />
        <Small name={node.icon} x={x + 8.5} y={y + h / 2 - 6.5} size={13} />
        <text
          aria-hidden="true"
          className="kit-diagram-name"
          x={x + 33}
          y={y + h / 2}
        >
          {fitted(node.name, room, MONO)}
        </text>
        <text
          aria-hidden="true"
          className="kit-diagram-kind"
          x={x + node.w - 11}
          y={y + h / 2}
        >
          Human gate
        </text>
      </>
    );
  const two = node.note !== undefined && node.note !== "";
  return (
    <>
      <rect
        className="kit-diagram-tile"
        x={x + 9}
        y={y + (h - 22) / 2}
        width={22}
        height={22}
        rx={6}
      />
      <Small name={node.icon} x={x + 13} y={y + (h - 14) / 2} size={14} />
      <text
        aria-hidden="true"
        className="kit-diagram-name"
        x={x + 39}
        y={two ? y + 18 : y + h / 2}
      >
        {fitted(node.name, room)}
      </text>
      {two && (
        <text
          aria-hidden="true"
          className="kit-diagram-note"
          x={x + 39}
          y={y + 36}
        >
          {fitted(node.note ?? "", node.w - 39 - 10, SANS)}
        </text>
      )}
    </>
  );
}

export function Node(props: {
  readonly node: DiagramNode;
  readonly selected: boolean;
  readonly onSelect: (id: string) => void;
}) {
  const { node, selected, onSelect } = props;
  const { x, y, w, h, counted = false } = node;
  const pill = node.drawn === "pill";
  const count = { w: countWidth(node.count ?? "00 tasks"), h: 18 };
  const room = pill ? w - 33 - 78 : w - 39 - 10 - (counted ? count.w + 9 : 0);
  const called =
    node.what === node.name ? node.name : `${node.what} ${node.name}`;
  const spoken = [
    called,
    node.where,
    node.note,
    node.count,
    node.markWords,
    checkpointWords(node.checkpoints),
  ]
    .filter((part) => part !== undefined && part !== "")
    .join(", ");
  const select = () => onSelect(node.id);
  return (
    // The words lie on the button and not in it: what it is called is its label, whole and in order.
    // A press on the words is a press on the button under them; the keys are the button's own.
    <g
      className="kit-diagram-node"
      data-hue={node.hue ?? "neutral"}
      data-drawn={pill ? "pill" : "box"}
      data-selected={selected}
      data-faded={node.faded === true}
      onClick={(event) => {
        event.stopPropagation();
        select();
      }}
    >
      <title>{node.known ?? node.name}</title>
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
          rx={pill ? h / 2 + 3 : 10}
        />
        <rect
          className="kit-diagram-box"
          x={x}
          y={y}
          width={w}
          height={h}
          rx={pill ? h / 2 : 8}
        />
      </g>
      <Words node={node} room={room} />
      {counted && (
        <>
          <rect
            className="kit-diagram-pill"
            x={x + w - count.w - 9}
            y={y + (h - count.h) / 2}
            width={count.w}
            height={count.h}
            rx={count.h / 2}
          />
          <text
            aria-hidden="true"
            className="kit-diagram-count"
            x={x + w - 9 - count.w / 2}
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
          x={x + w - 7}
          y={y - 7}
          width={15}
          height={15}
          rx={node.mark === "run" ? 7.5 : 3.5}
        >
          <title>{node.markWords}</title>
        </rect>
      )}
      <CheckpointTag
        names={node.checkpoints}
        x={x + 8}
        room={w - 16}
        // A little under the edge, clear of the words in a low pill.
        y={y + h + 5}
        at="middle"
      />
    </g>
  );
}
