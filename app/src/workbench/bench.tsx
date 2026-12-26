/**
 * How a section draws its component: every state, with its name, on each surface it may sit on. What
 * a section needs of React (a value it holds, a box to draw in) it takes from here: the root's Knip
 * reads a `*.bench.tsx` as the root's own file, and React is not the root's.
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import "./bench.css";

export type Surface = "window" | "card" | "sidebar" | "canvas";

/** The surfaces a part sits on when its section does not say otherwise. */
export const PAPER: readonly Surface[] = ["window", "card"];

/** For a control, which stands anywhere on a page. */
export const EVERY: readonly Surface[] = [
  "window",
  "card",
  "sidebar",
  "canvas",
];
export const ANYWHERE = { on: EVERY, narrow: true };

export interface BenchState {
  readonly name: string;
  /** Draws every interactive part as if it were so; the stylesheets read it as `data-force`. */
  readonly force?: "hover" | "focus" | "pressed";
  /** Drawn on this surface only, for what the page can hold once: an open list has the focus. */
  readonly only?: Surface;
  /** A name in it that must be told apart on the page takes the surface in. */
  readonly draw: (surface: Surface) => ReactNode;
}

/**
 * One section of the workbench, at `/workbench?section=<id>`. The file beside a component
 * (`<component>.bench.tsx`) exports its sections as `SECTIONS`, and `sections.ts` finds them.
 */
export interface BenchSection {
  readonly id: string;
  readonly title: string;
  readonly states: readonly BenchState[];
  /** The surfaces it is drawn on; the window and a card without it. */
  readonly on?: readonly Surface[];
  /** Each state in the width a control has in a form. */
  readonly narrow?: boolean;
  /**
   * Its place in the list: lower is earlier. The sections that stood in the list when it was
   * written by hand have one, in tens. A new section needs none: it comes after those, by its id.
   */
  readonly order?: number;
}

export function Bench(props: {
  readonly states: readonly BenchState[];
  readonly on?: readonly Surface[] | undefined;
  /** Each state in the width a control has in a form, and not in that of the page. */
  readonly narrow?: boolean | undefined;
}) {
  const { states, on = PAPER, narrow = false } = props;
  return on.map((surface) => (
    <div
      key={surface}
      className="bench-paper"
      data-surface={surface}
      data-narrow={narrow}
    >
      <h3>On the {surface}</h3>
      {states
        .filter(({ only = surface }) => only === surface)
        .map(({ name, force, draw }) => (
          <div
            key={name}
            role="group"
            aria-label={name}
            className="bench-state"
            data-force={force}
          >
            <span className="bench-state-name">{name}</span>
            <div>{draw(surface)}</div>
          </div>
        ))}
    </div>
  ));
}

/** The states a pointer or the focus makes, of a control drawn by `draw`. */
export const touched = (
  /** What the names of the states start with, when a section has several controls. */
  of: string,
  draw: BenchState["draw"],
): BenchState[] => [
  { name: `${of}, rest`, draw },
  { name: `${of}, hover`, force: "hover", draw },
  { name: `${of}, focus-visible`, force: "focus", draw },
  { name: `${of}, pressed`, force: "pressed", draw },
];

/** Holds a value that starts at `from`, for a component whose value comes from outside it. */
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
