/** How a component's section of the workbench is laid out: its states, on each surface it sits on. */
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { ColourToken } from "../theme/pairs.ts";

const PAGE_SURFACES: readonly ColourToken[] = [
  "surface-window",
  "surface-card",
  "surface-sidebar",
  "surface-canvas",
];

/** The same states once on each surface. `states` is given the surface, to make names unique. */
export function OnSurfaces(props: {
  readonly states: (surface: string) => ReactNode;
  readonly on?: readonly ColourToken[];
}) {
  const { states, on = PAGE_SURFACES } = props;
  return on.map((surface) => (
    <div
      key={surface}
      className="bench-on"
      data-surface={surface}
      style={{ backgroundColor: `var(--ofs-${surface})` }}
    >
      <p className="bench-value">{surface}</p>
      <div className="bench-states">{states(surface)}</div>
    </div>
  ));
}

/** One state, under its label. `force` draws it as under a pointer, pressed or with the focus. */
export function State(props: {
  readonly name: string;
  readonly force?: "hover" | "pressed" | "focus";
  /** For what needs the width of the page. */
  readonly wide?: boolean;
  readonly children: ReactNode;
}) {
  const { name, force, wide = false, children } = props;
  return (
    <div
      role="group"
      aria-label={name}
      className="bench-state"
      data-force={force}
      data-wide={wide}
    >
      <p className="bench-value">{name}</p>
      {children}
    </div>
  );
}

/** The states a pointer or the focus makes, for a control drawn by `draw`. */
export const Touched = (props: {
  /** What the names of the states start with, when a section has several controls. */
  readonly of: string;
  readonly draw: () => ReactNode;
}) =>
  [
    { name: "rest" },
    { name: "hover", force: "hover" as const },
    { name: "focus-visible", force: "focus" as const },
    { name: "pressed", force: "pressed" as const },
  ].map(({ name, ...forced }) => (
    <State key={name} name={`${props.of}, ${name}`} {...forced}>
      {props.draw()}
    </State>
  ));

/** Holds a value that starts at `from`, for a control whose value comes from outside it. */
export const useHeld = <Value,>(from: Value) => useState(from);

/** The box (`.bench-stage`) for what would else be drawn over the page. */
export const useStage = () => useRef<HTMLDivElement>(null);

/** Runs `act` once, when what calls it is on the page. */
export function useOnce(act: () => void) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    act();
  }, [act]);
}

/** Text longer than its place, with a word that has no place to break. */
export const LONG_TEXT =
  "Check that the pull request still merges after the queue has moved, in ofs-runtime/workspaces/a-name-with-no-place-to-break-anywhere-in-it";
