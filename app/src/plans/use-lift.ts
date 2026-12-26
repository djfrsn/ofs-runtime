/**
 * Dragging in a draft. A row or a feature is lifted by its handle, or with a mouse anywhere on it.
 * A line shows where it would stand, and nothing is moved before it is dropped there. Escape puts
 * it back. The handle alone, pressed without moving, opens the menu that does the same.
 */
import {
  type PointerEvent as Pressed,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { scrollerOf } from "../kit/scroller.ts";
import { dropTarget } from "./draft-model.ts";
import type { Movable } from "./draft-rows.tsx";

/** Pixels the pointer goes before a press is a drag. */
const LIFTS_AT = 5;
/** Pixels from the edge of what scrolls where it scrolls by itself, and how far in a frame. */
const EDGE = 48;
const STEP = 9;

/** What is dragged, as its element says it. */
const liftedOf = (from: HTMLElement): Movable => ({
  keys: keysOf(from),
  name: from.dataset["name"] ?? "",
  grip: from.querySelector<HTMLElement>("[data-grip]")?.dataset["grip"] ?? "",
});

export type DropAt = Exclude<ReturnType<typeof dropTarget>, undefined>;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** What stands under a drag: a row, or a feature as a whole. */
const keysOf = ({ dataset }: HTMLElement) =>
  (dataset["lift"] ?? "").split("\n").filter((key) => key !== "");

const awayFrom = ({ x, y }: Point, element: Element) => {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return Math.hypot(
    Math.max(left - x, 0, x - right),
    Math.max(top - y, 0, y - bottom),
  );
};

function placeAt(
  root: HTMLElement,
  point: Point,
  feature: boolean,
):
  | { readonly zone: HTMLElement; readonly side: "before" | "after" }
  | undefined {
  const zones = [
    ...root.querySelectorAll<HTMLElement>(
      feature ? "[data-feature]" : "[data-lift]:not([data-feature])",
    ),
    // A feature that is closed shows no row to drop beside.
    ...(feature
      ? []
      : root.querySelectorAll<HTMLElement>(
          '[data-feature][data-open="false"]',
        )),
  ];
  const [zone] = zones
    .filter((one) => keysOf(one).length > 0)
    .map((one) => ({ one, away: awayFrom(point, one) }))
    .toSorted((a, b) => a.away - b.away);
  if (zone === undefined) return undefined;
  const { top, height } = zone.one.getBoundingClientRect();
  return {
    zone: zone.one,
    side: point.y < top + height / 2 ? "before" : "after",
  };
}

function scrollAt(scroller: Element | null, { y }: Point): void {
  if (scroller === null) return;
  const whole = scroller === document.scrollingElement;
  const box = scroller.getBoundingClientRect();
  const from = whole ? 0 : box.top;
  const to = whole ? window.innerHeight : box.bottom;
  if (y < from + EDGE) scroller.scrollTop -= STEP;
  else if (y > to - EDGE) scroller.scrollTop += STEP;
}

const stopClick = (click: MouseEvent) => {
  click.preventDefault();
  click.stopPropagation();
};

/** Follows one press until it ends; gives what ends it early. */
function followPress(given: {
  readonly root: HTMLElement;
  readonly from: HTMLElement;
  readonly press: Pressed;
  readonly order: () => readonly string[];
  readonly ghost: RefObject<HTMLElement | null>;
  readonly onLift: (lifted: Movable | undefined) => void;
  readonly onStays: (stays: boolean) => void;
  readonly onDrop: (moved: Movable, to: DropAt) => void;
}): () => void {
  const { root, from, press, order, ghost, onLift, onStays, onDrop } = given;
  const start: Point = { x: press.clientX, y: press.clientY };
  const { pointerId } = press;
  const moved = liftedOf(from);
  const { keys } = moved;
  const feature = from.dataset["feature"] !== undefined;
  const scroller = scrollerOf(root);
  const ended = new AbortController();
  let at = start;
  let lifted = false;
  let line: HTMLElement | undefined;
  let to: DropAt | undefined;
  let frame = 0;

  const unline = () => {
    delete line?.dataset["drop"];
    line = undefined;
  };
  const look = () => {
    scrollAt(scroller, at);
    if (ghost.current !== null)
      ghost.current.style.translate = `${at.x}px ${at.y}px`;
    const place = placeAt(root, at, feature);
    const beside =
      place === undefined
        ? undefined
        : keysOf(place.zone).at(place.side === "before" ? 0 : -1);
    to =
      place === undefined || beside === undefined
        ? undefined
        : dropTarget(order(), keys, { key: beside, side: place.side });
    onStays(to === undefined);
    unline();
    if (to !== undefined && place !== undefined) {
      line = place.zone;
      line.dataset["drop"] = place.side;
    }
    frame = requestAnimationFrame(look);
  };
  const end = () => {
    ended.abort();
    cancelAnimationFrame(frame);
    unline();
    if (lifted) onLift(undefined);
  };
  const { signal } = ended;
  const mine = (event: PointerEvent) => event.pointerId === pointerId;
  window.addEventListener(
    "pointermove",
    (event) => {
      if (!mine(event)) return;
      at = { x: event.clientX, y: event.clientY };
      if (lifted || Math.hypot(at.x - start.x, at.y - start.y) < LIFTS_AT)
        return;
      lifted = true;
      onLift(moved);
      frame = requestAnimationFrame(look);
    },
    { signal },
  );
  window.addEventListener(
    "pointerup",
    (event) => {
      if (!mine(event)) return;
      const goes = to;
      const dropped = lifted;
      end();
      if (!dropped) return;
      // The press that ends a drag is no click on what it began at.
      window.addEventListener("click", stopClick, {
        capture: true,
        once: true,
      });
      setTimeout(() => window.removeEventListener("click", stopClick, true));
      if (goes !== undefined) onDrop(moved, goes);
    },
    { signal },
  );
  window.addEventListener("pointercancel", end, { signal });
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || !lifted) return;
      event.preventDefault();
      event.stopPropagation();
      end();
    },
    { signal, capture: true },
  );
  return end;
}

/**
 * `root` holds what can be dragged: each has `data-lift` with its keys, one on a line, and
 * `data-name`; a feature also has `data-feature` and `data-open`.
 */
export function useLift(given: {
  readonly root: RefObject<HTMLElement | null>;
  /** The keys of the draft in their order, without those that were removed. */
  readonly order: readonly string[];
  /** Whether the reader may move anything. */
  readonly may: boolean;
  readonly onDrop: (moved: Movable, to: DropAt) => void;
}) {
  const { root, order, may, onDrop } = given;
  const [lifted, lift] = useState<Movable>();
  const [stays, stay] = useState(false);
  const ghost = useRef<HTMLDivElement>(null);
  const now = useRef({ order, onDrop });
  const stop = useRef<() => void>(undefined);
  useEffect(() => {
    now.current = { order, onDrop };
  });
  useEffect(() => () => stop.current?.(), []);
  const onPointerDown = (press: Pressed) => {
    const { target } = press;
    if (!may || press.button !== 0 || !(target instanceof Element)) return;
    const from = target.closest<HTMLElement>("[data-lift]");
    if (root.current === null || from === null) return;
    const handle = target.closest("[data-grip]") !== null;
    // A finger on a row scrolls the page. What is pressed for something else is not lifted.
    if (!handle && press.pointerType !== "mouse") return;
    if (!handle && target.closest("[data-still]") !== null) return;
    stop.current?.();
    stop.current = followPress({
      root: root.current,
      from,
      press,
      ghost,
      order: () => now.current.order,
      onLift: lift,
      onStays: stay,
      onDrop: (moved, to) => now.current.onDrop(moved, to),
    });
  };
  return { lifted, stays, ghost, onPointerDown };
}
