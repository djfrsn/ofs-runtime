/**
 * The slots of a factory as a bar: a part for each lane, as wide as its share, with a cell for each
 * slot, and behind a thin line those kept for other work. A line between two lanes is a slider: it
 * is dragged, or moved with the arrow keys, and slots go from the one to the other.
 */
import { Fragment, type PointerEvent, useRef } from "react";
import "./slots.css";
import { Tooltip } from "./tooltip.tsx";

/** A slot: in use by whose it is, free, or lent to another. */
export type SlotCell = "used" | "free" | { readonly lentTo: string };

export interface SlotsPart {
  readonly id: string;
  readonly name: string;
  /** A shorter name, for its place in the bar. */
  readonly short?: string;
  /** Its part of all slots: "37.5%". */
  readonly share?: string;
  readonly cells: readonly SlotCell[];
}

/** What a line does: `at` counts the lines from the first, `slots` is what the lane before it has then. */
export interface SlotLines {
  /** While it is dragged. */
  readonly onMove: (at: number, slots: number) => void;
  /** Dropped, or moved with a key. */
  readonly onDrop: (at: number, slots: number) => void;
  /** Let go without a change. */
  readonly onLeave: () => void;
}

const count = (cells: readonly SlotCell[], is: SlotCell) =>
  cells.filter((cell) => cell === is).length;

/** What the cells of a part show, in words. */
function cellWords(cells: readonly SlotCell[]): string {
  const [used, free] = [count(cells, "used"), count(cells, "free")];
  return [
    `${used} of ${cells.length} in use`,
    ...(free > 0 ? [`${free} free`] : []),
  ].join(", ");
}

/** A press says whose task is in it: a finger cannot hover. */
const Lent = ({ to }: { readonly to: string }) => (
  <Tooltip text={`Lent to ${to}`} stays>
    <button
      type="button"
      className="ofs-slots-cell"
      data-is="lent"
      aria-label={`Lent to ${to}`}
    />
  </Tooltip>
);

const Part = (props: { readonly part: SlotsPart; readonly kept?: boolean }) => {
  const { part, kept = false } = props;
  const { name, short = name, share, cells } = part;
  return (
    <div
      className="ofs-slots-part"
      data-kept={kept || undefined}
      style={{ flexGrow: cells.length }}
      hidden={cells.length === 0}
    >
      <span className="ofs-slots-name" title={name}>
        <span title={name}>{short}</span>
        {share !== undefined && <b>{share}</b>}
      </span>
      <span className="kit-spoken">{cellWords(cells)}</span>
      <span className="ofs-slots-cells">
        {placed(cells).map(({ cell, place }) =>
          cell === "used" || cell === "free" ? (
            <span
              key={place}
              className="ofs-slots-cell"
              data-is={cell}
              title={cell === "used" ? "In use" : "Free"}
            />
          ) : (
            <Lent key={place} to={cell.lentTo} />
          ),
        )}
      </span>
    </div>
  );
};

/** A slot is known by its place alone. */
const placed = (cells: readonly SlotCell[]) =>
  cells.map((cell, at) => ({ cell, place: at + 1 }));

const KEYS: ReadonlyMap<string, number> = new Map([
  ["ArrowRight", 1],
  ["ArrowUp", 1],
  ["ArrowLeft", -1],
  ["ArrowDown", -1],
  ["Home", -Infinity],
  ["End", Infinity],
]);

const widthOf = (element: Element | null) =>
  element?.getBoundingClientRect().width ?? 0;

function Line(props: {
  readonly at: number;
  readonly before: SlotsPart;
  readonly after: SlotsPart;
  readonly lines: SlotLines;
}) {
  const { at, before, after, lines } = props;
  const slots = before.cells.length;
  const both = slots + after.cells.length;
  /** Where the drag began, how wide a slot was then, and what it has come to. */
  const drag = useRef<{ x: number; wide: number; from: number; to: number }>(
    undefined,
  );
  const within = (to: number) => Math.min(both, Math.max(0, to));
  const leave = () => {
    if (drag.current === undefined) return;
    drag.current = undefined;
    lines.onLeave();
  };
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    const { currentTarget: line, button, clientX: x, pointerId } = event;
    const wide =
      widthOf(line.previousElementSibling) + widthOf(line.nextElementSibling);
    if (button !== 0 || both === 0 || wide === 0) return;
    line.setPointerCapture(pointerId);
    drag.current = { x, wide: wide / both, from: slots, to: slots };
  };
  const onPointerMove = ({ clientX }: PointerEvent<HTMLElement>) => {
    const { current } = drag;
    if (current === undefined) return;
    const { x, wide, from, to } = current;
    const next = within(from + Math.round((clientX - x) / wide));
    if (next === to) return;
    current.to = next;
    lines.onMove(at, next);
  };
  const onPointerUp = () => {
    const { current } = drag;
    if (current === undefined || current.to === current.from) return leave();
    drag.current = undefined;
    lines.onDrop(at, current.to);
  };
  return (
    <button
      type="button"
      role="slider"
      className="ofs-slots-line"
      aria-label={`Slots between ${before.name} and ${after.name}`}
      aria-valuemin={0}
      aria-valuemax={both}
      aria-valuenow={slots}
      aria-valuetext={`${before.name} ${slots}, ${after.name} ${both - slots}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={leave}
      onLostPointerCapture={leave}
      onKeyDown={(event) => {
        if (event.key === "Escape") return leave();
        const by = KEYS.get(event.key);
        if (by === undefined || drag.current !== undefined) return;
        event.preventDefault();
        const next = within(slots + by);
        if (next !== slots) lines.onDrop(at, next);
      }}
    />
  );
}

export const SlotsBar = (props: {
  readonly lanes: readonly SlotsPart[];
  /** Kept for other work: only those that have one. */
  readonly kept: readonly SlotsPart[];
  /** Without it the lines cannot be moved. */
  readonly lines?: SlotLines | undefined;
}) => {
  const { lanes, kept, lines } = props;
  return (
    <div className="ofs-slots-bar">
      {lanes.map((part, at) => {
        const before = lanes[at - 1];
        return (
          <Fragment key={part.id}>
            {before !== undefined &&
              (lines === undefined ? (
                <span className="ofs-slots-line" data-off />
              ) : (
                <Line at={at - 1} before={before} after={part} lines={lines} />
              ))}
            <Part part={part} />
          </Fragment>
        );
      })}
      {kept.map((part) => (
        <Part key={part.id} part={part} kept />
      ))}
    </div>
  );
};
