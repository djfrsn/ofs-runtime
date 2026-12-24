/** Where parts stand: one below the other, side by side, on a grid of columns, or in two panes. */
import type { CSSProperties, ReactNode } from "react";
import "./layout.css";

/** A size: three steps, and `fill`, which takes what is left. */
export type Size = "small" | "medium" | "large" | "fill";

/** A gap: the same steps, one between small and medium, and none. */
export type Gap = "none" | "small" | "snug" | "medium" | "large";

interface Box {
  readonly gap?: Gap;
  readonly children?: ReactNode;
}

export function Stack({ gap = "medium", children }: Box) {
  return (
    <div className="ofs-stack" data-gap={gap}>
      {children}
    </div>
  );
}

/**
 * Parts side by side, which go to a next line when they do not fit. With `apart` the first stands at
 * the start and the last at the end.
 */
export function Row({
  gap = "medium",
  apart,
  children,
}: Box & { readonly apart?: boolean }) {
  return (
    <div className="ofs-row" data-gap={gap} data-apart={apart}>
      {children}
    </div>
  );
}

/** The custom properties `layout.css` reads. They count columns; no size is given here. */
interface Columns extends CSSProperties {
  readonly "--columns"?: number;
  readonly "--span"?: number;
}

export function Grid({
  gap = "medium",
  columns,
  wraps,
  children,
}: Box & {
  readonly columns: number;
  /** A part that would be too narrow in its columns goes to a line of its own. */
  readonly wraps?: boolean;
}) {
  const style: Columns = { "--columns": columns };
  return (
    <div className="ofs-grid" data-gap={gap} data-wraps={wraps} style={style}>
      {children}
    </div>
  );
}

/** One part of a row, with a size, or of a grid, with the number of columns it spans. */
export function Item(props: {
  readonly size?: Size;
  readonly span?: number;
  readonly children?: ReactNode;
}) {
  const style: Columns = { "--span": props.span ?? 1 };
  return (
    <div className="ofs-item" data-size={props.size} style={style}>
      {props.children}
    </div>
  );
}

/** Two panes with a line between them. `first` is the size of the first; the second fills. */
export function Split(props: {
  readonly first?: Size;
  readonly panes: readonly [ReactNode, ReactNode];
}) {
  const { first = "medium", panes } = props;
  return (
    <div className="ofs-split" data-first={first}>
      <div className="ofs-pane">{panes[0]}</div>
      <div className="ofs-pane">{panes[1]}</div>
    </div>
  );
}
