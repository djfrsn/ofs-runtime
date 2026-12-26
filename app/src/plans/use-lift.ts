/**
 * Dragging in a draft and in the queue. A row or a feature is lifted by its handle, or with a mouse anywhere on it.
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
import type { QueueTarget } from "../../../src/app/act-queue.ts";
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

/** A list something can be dropped in: a draft, a lane, the Backlog. */
export interface LiftPlace {
  /** The keys that can be moved there, in their order. */
  readonly order: readonly string[];
  /** What a drop after its last one, or into it while it is empty, asks for. */
  readonly end: QueueTarget;
  /** The same of a drop on what comes next in it. */
  readonly front?: QueueTarget;
}

/** Where a drop would go; nothing where it would change nothing. */
interface Aim {
  readonly to: QueueTarget | undefined;
  /** What the line is drawn at, and on which side; `in` an empty list. */
  readonly zone: HTMLElement;
  readonly side: "before" | "after" | "in";
}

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

/** The nearest to the pointer; the first of those that are as near. */
const nearest = (point: Point, all: readonly HTMLElement[]) =>
  all
    .map((one) => ({ one, away: awayFrom(point, one) }))
    .toSorted((a, b) => a.away - b.away)[0]?.one;

const ROWS = "[data-lift]:not([data-feature])";
// A feature that is closed shows no row to drop beside.
const FOR_TASKS = `${ROWS}, [data-feature][data-open="false"]`;
const FOR_FEATURES = "[data-feature], [data-next]";

/** What a drop beside a row or a feature asks for; nothing where it would change nothing. */
function targetBeside(
  { order, end, front }: LiftPlace,
  moving: readonly string[],
  zone: HTMLElement,
  side: "before" | "after",
): QueueTarget | undefined {
  // Of a feature those it lists: what comes next may be of it too, and stands apart.
  const shown = zone.dataset["shown"]?.split("\n") ?? keysOf(zone);
  const beside = shown.at(side === "before" ? 0 : -1) ?? "";
  const to = dropTarget(order, moving, { key: beside, side });
  if (to === undefined) return undefined;
  if (side === "before" && zone.dataset["next"] !== undefined)
    return front ?? to;
  return to === "end" ? end : to;
}

/** Where a drop of `moving` at the pointer goes. A list may be drawn in several parts, as a lane is. */
function aimAt(
  root: HTMLElement,
  point: Point,
  moving: { readonly keys: readonly string[]; readonly feature: boolean },
  places: ReadonlyMap<string, LiftPlace>,
): Aim | undefined {
  const lists = [...root.querySelectorAll<HTMLElement>("[data-place]")];
  const list = nearest(point, lists);
  const place = places.get(list?.dataset["place"] ?? "");
  if (list === undefined || place === undefined) return undefined;
  const zones = lists
    .filter(({ dataset }) => dataset["place"] === list.dataset["place"])
    .flatMap((one) => [
      ...one.querySelectorAll<HTMLElement>(
        moving.feature ? FOR_FEATURES : FOR_TASKS,
      ),
    ])
    .filter((one) => keysOf(one).length > 0);
  const zone = nearest(point, zones);
  if (zone === undefined) return { to: place.end, zone: list, side: "in" };
  const { top, height } = zone.getBoundingClientRect();
  const isNext = zone.dataset["next"] !== undefined;
  // On what comes next is before it: the rest of the list begins under it.
  const side =
    point.y < top + (isNext ? height : height / 2) ? "before" : "after";
  return { to: targetBeside(place, moving.keys, zone, side), zone, side };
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

/** What is wider than the page scrolls at its sides, while the pointer is over it. */
function scrollBeside(root: HTMLElement, { x, y }: Point): void {
  const wide = root.querySelector("[data-sideways]");
  if (wide === null) return;
  const { left, right, top, bottom } = wide.getBoundingClientRect();
  if (y < top || y > bottom) return;
  if (x < left + EDGE) wide.scrollLeft -= STEP;
  else if (x > right - EDGE) wide.scrollLeft += STEP;
}

/** Beside the pointer, and whole in the window: what comes along is said at the card's end. */
function stand(card: HTMLElement, { x, y }: Point): void {
  const past = card.offsetLeft + card.offsetWidth;
  card.style.translate = `${Math.min(x, window.innerWidth - past)}px ${y}px`;
}

const prevent = (event: Event) => event.preventDefault();

const stopClick = (click: MouseEvent) => {
  click.preventDefault();
  click.stopPropagation();
};

/** Follows one press until it ends; gives what ends it early. */
function followPress(given: {
  readonly root: HTMLElement;
  readonly from: HTMLElement;
  readonly press: Pressed;
  readonly places: () => ReadonlyMap<string, LiftPlace>;
  readonly ghost: RefObject<HTMLElement | null>;
  readonly onLift: (lifted: Movable | undefined) => void;
  /** Each time a drop would go elsewhere. */
  readonly onAim: (to: QueueTarget | undefined) => void;
  readonly onDrop: (moved: Movable, to: QueueTarget) => void;
}): () => void {
  const { root, from, press, places, ghost, onLift, onAim, onDrop } = given;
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
  let to: QueueTarget | undefined;
  let frame = 0;

  const unline = () => {
    delete line?.dataset["drop"];
    line = undefined;
  };
  const look = () => {
    scrollAt(scroller, at);
    scrollBeside(root, at);
    if (ghost.current !== null) stand(ghost.current, at);
    const aim = aimAt(root, at, { keys, feature }, places());
    if (JSON.stringify(aim?.to) !== JSON.stringify(to)) onAim(aim?.to);
    to = aim?.to;
    unline();
    if (to !== undefined && aim !== undefined) {
      line = aim.zone;
      line.dataset["drop"] = aim.side;
    }
    frame = requestAnimationFrame(look);
  };
  const end = () => {
    ended.abort();
    cancelAnimationFrame(frame);
    unline();
    if (!lifted) return;
    onLift(undefined);
    onAim(undefined);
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
  // On text that is selected the browser would begin a drag of its own, and cancel the pointer.
  window.addEventListener("dragstart", prevent, { signal });
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || !lifted) return;
      event.preventDefault();
      event.stopPropagation();
      end();
      // The button is still held: what it goes over now is not selected.
      window.addEventListener("selectstart", prevent);
      const free = () => window.removeEventListener("selectstart", prevent);
      window.addEventListener("pointerup", free, { once: true });
    },
    { signal, capture: true },
  );
  return end;
}

/**
 * `root` holds what can be dragged: each has `data-lift` with its keys, one on a line, and
 * `data-name`; a feature also has `data-feature` and `data-open`, and `data-shown` with the keys it
 * lists where those are others; what comes next in a lane has `data-next`. They stand in elements
 * with `data-place`, the name of their list in `places`.
 */
export function useLift(given: {
  readonly root: RefObject<HTMLElement | null>;
  readonly places: ReadonlyMap<string, LiftPlace>;
  /** Whether the reader may move anything. */
  readonly may: boolean;
  readonly onDrop: (moved: Movable, to: QueueTarget) => void;
}) {
  const { root, places, may, onDrop } = given;
  const [lifted, lift] = useState<Movable>();
  const [to, aim] = useState<QueueTarget>();
  const ghost = useRef<HTMLDivElement>(null);
  const now = useRef({ places, onDrop });
  const stop = useRef<() => void>(undefined);
  useEffect(() => {
    now.current = { places, onDrop };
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
      places: () => now.current.places,
      onLift: lift,
      onAim: aim,
      onDrop: (moved, goes) => now.current.onDrop(moved, goes),
    });
  };
  return { lifted, to, stays: to === undefined, ghost, onPointerDown };
}
