/** How a section draws its component: every state, with its name, on each surface it may sit on. */
import { type ReactNode, useState } from "react";
import "./bench.css";

/** The surfaces a component of `src/kit` sits on. */
const SURFACES = ["window", "card"] as const;

export type Surface = (typeof SURFACES)[number];

export interface BenchState {
  readonly name: string;
  /** Draws every interactive part as if it were so; the stylesheets read it as `data-force`. */
  readonly force?: "hover" | "focus" | "pressed";
  /** A name in it that must be told apart on the page takes the surface in. */
  readonly draw: (surface: Surface) => ReactNode;
}

/** Holds a value for what it draws, as a view does, so that a sample can change in place. */
export function Held<T>(props: {
  readonly start: T;
  readonly draw: (value: T, change: (next: T) => void) => ReactNode;
}) {
  const [value, setValue] = useState<T>(props.start);
  return props.draw(value, (next) => setValue(() => next));
}

export function Bench(props: { readonly states: readonly BenchState[] }) {
  return SURFACES.map((surface) => (
    <div key={surface} className="bench-paper" data-surface={surface}>
      <h3>On the {surface}</h3>
      {props.states.map(({ name, force, draw }) => (
        <div key={name} className="bench-state" data-state={name}>
          <span className="bench-state-name">{name}</span>
          <div data-force={force}>{draw(surface)}</div>
        </div>
      ))}
    </div>
  ));
}
