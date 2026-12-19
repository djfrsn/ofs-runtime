/**
 * Stat tile: one number and what it counts, side by side with others in a StatGrid. A tile with
 * an address is a link to what it counts. A zero is drawn quieter, never left out; a number that
 * needs a person is drawn in the accent.
 */
import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export function StatGrid(props: {
  readonly label?: string;
  readonly children: ReactNode;
}) {
  return (
    <ul
      aria-label={props.label}
      data-slot="stat-grid"
      className="m-0 grid list-none grid-cols-3 gap-(--ofs-border-width) overflow-hidden rounded-stat border-hair border-line bg-line p-0"
    >
      {props.children}
    </ul>
  );
}

export function StatTile(props: {
  readonly value: string;
  /** What the value counts, as words and symbols; it must make sense without the number. */
  readonly label: ReactNode;
  readonly href?: string;
  readonly attention?: boolean;
  readonly zero?: boolean;
}) {
  const valueClass = cx(
    "text-stat font-semibold leading-tight tabular-nums",
    props.zero === true
      ? "text-faint"
      : props.attention === true
        ? "text-accent-ink"
        : "text-ink",
  );
  const body = (
    <>
      <span data-slot="stat-value" className={valueClass}>
        {props.value}
      </span>
      <span
        data-slot="stat-label"
        className="flex items-center gap-2xs whitespace-nowrap text-sm text-muted"
      >
        {props.label}
      </span>
    </>
  );
  const boxClass = "flex h-full flex-col gap-3xs bg-surface px-sm py-xs";
  return (
    <li data-slot="stat" data-zero={props.zero === true ? "true" : undefined}>
      {props.href === undefined ? (
        <div className={boxClass}>{body}</div>
      ) : (
        <a
          href={props.href}
          className={cx(boxClass, "no-underline hover:bg-surface-alt")}
        >
          {body}
        </a>
      )}
    </li>
  );
}
