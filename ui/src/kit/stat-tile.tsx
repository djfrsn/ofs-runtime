/**
 * Stat tile: one number and what it counts, side by side with others in a StatGrid. A tile with
 * an address is a link to what it counts. A zero is drawn quieter, never left out; a number that
 * needs a person is drawn in the accent; a value that was not reported is said in words, in
 * italics, never as a zero, with the reason when there is one.
 *
 * A tile may also carry a note under the value, the sample it is over ("of 7 tasks"), and the one
 * line of its definition. `slot` names the tile and its parts for a theme (`stat`, `stat-value`,
 * `stat-label`, `stat-note`, `stat-sample`, `stat-why`, `stat-definition` by default).
 */
import type { ReactNode } from "react";
import type { DataAttributes } from "./attributes.ts";
import { cx } from "./cx.ts";

/**
 * `3`: three to a row, joined by hairlines (the overview's counts). `fit`: as many to a row as the
 * space holds, each tile framed on its own.
 */
export type StatColumns = 3 | "fit";

const GRID = {
  3: "grid-cols-3 gap-(--ofs-border-width) overflow-hidden rounded-stat frame border-line bg-line",
  fit: "grid-cols-[repeat(auto-fill,minmax(min(100%,var(--ofs-stat-min-width)),1fr))] gap-sm *:min-w-0 *:overflow-hidden *:rounded-card *:frame-card *:border-card-line *:shadow-elevated",
} satisfies { readonly [C in StatColumns]: string };

export function StatGrid(props: {
  readonly label?: string;
  readonly columns?: StatColumns;
  /** The grid's slot (`stat-grid` by default). */
  readonly slot?: string;
  readonly children: ReactNode;
}) {
  const columns = props.columns ?? 3;
  return (
    <ul
      aria-label={props.label}
      data-slot={props.slot ?? "stat-grid"}
      data-columns={columns}
      className={cx("m-0 grid list-none p-0", GRID[columns])}
    >
      {props.children}
    </ul>
  );
}

export interface StatTileProps extends DataAttributes {
  readonly value: string;
  /** What the value counts, as words and symbols; it must make sense without the number. */
  readonly label: ReactNode;
  readonly href?: string;
  /** What the link says to a screen reader, when the value and label do not say where it goes. */
  readonly linkLabel?: string;
  /** `value`: only the value is the link (a tile with more than a number); `tile` by default. */
  readonly link?: "tile" | "value";
  readonly attention?: boolean;
  readonly zero?: boolean;
  /** The value was not reported: `value` says so in words, and `why` says why, when known. */
  readonly missing?: boolean;
  readonly why?: ReactNode;
  readonly note?: ReactNode;
  readonly sample?: ReactNode;
  readonly definition?: ReactNode;
  /** The label above the value instead of under it. */
  readonly labelFirst?: boolean;
  readonly slot?: string;
}

function valueClass(props: StatTileProps): string {
  return cx(
    "text-stat leading-tight tabular-nums break-words",
    props.missing === true
      ? "font-normal text-muted italic"
      : props.zero === true
        ? "font-semibold text-faint"
        : props.attention === true
          ? "font-semibold text-accent-ink"
          : "font-semibold text-ink",
  );
}

function TileValue(props: { readonly tile: StatTileProps }) {
  const { tile } = props;
  const slot = `${tile.slot ?? "stat"}-value`;
  if (tile.href !== undefined && tile.link === "value") {
    return (
      <a
        href={tile.href}
        aria-label={tile.linkLabel}
        data-slot={slot}
        className={cx(valueClass(tile), "focus-ring w-fit")}
      >
        {tile.value}
      </a>
    );
  }
  return (
    <span data-slot={slot} className={valueClass(tile)}>
      {tile.value}
    </span>
  );
}

function TileLabel(props: { readonly tile: StatTileProps }) {
  const { tile } = props;
  return (
    <span
      data-slot={`${tile.slot ?? "stat"}-label`}
      className={
        tile.labelFirst === true
          ? "text-sm font-semibold break-words text-muted"
          : "flex items-center gap-2xs whitespace-nowrap text-sm text-muted"
      }
    >
      {tile.label}
    </span>
  );
}

function TileMore(props: { readonly tile: StatTileProps }) {
  const { tile } = props;
  const slot = tile.slot ?? "stat";
  const line = (part: string, text: ReactNode, className: string) =>
    text === undefined ? null : (
      <span data-slot={`${slot}-${part}`} className={className}>
        {text}
      </span>
    );
  return (
    <>
      {tile.missing === true
        ? line("why", tile.why, "text-sm text-ink-2")
        : null}
      {line("note", tile.note, "text-sm text-muted")}
      {line("sample", tile.sample, "text-sm text-muted")}
      {tile.definition === undefined ? null : (
        <p
          data-slot={`${slot}-definition`}
          className="m-0 mt-2xs frame-t border-line pt-2xs text-sm break-words text-muted"
        >
          {tile.definition}
        </p>
      )}
    </>
  );
}

export function StatTile(props: StatTileProps) {
  // Every named prop is taken out, so `data` holds only the tile's `data-*` attributes.
  const {
    value: _value,
    label: _label,
    href,
    linkLabel,
    link,
    attention: _attention,
    zero,
    missing,
    why: _why,
    note: _note,
    sample: _sample,
    definition: _definition,
    labelFirst,
    slot,
    ...data
  } = props;
  const first = labelFirst === true;
  const body = (
    <>
      {first ? <TileLabel tile={props} /> : null}
      <TileValue tile={props} />
      {first ? null : <TileLabel tile={props} />}
      <TileMore tile={props} />
    </>
  );
  const boxClass = "flex h-full flex-col gap-3xs bg-surface px-sm py-xs";
  const tileLink = href !== undefined && link !== "value";
  return (
    <li
      {...data}
      data-slot={slot ?? "stat"}
      data-zero={zero === true ? "true" : undefined}
      data-missing={missing === true ? "true" : undefined}
    >
      {tileLink ? (
        <a
          href={href}
          aria-label={linkLabel}
          className={cx(boxClass, "no-underline hover:bg-surface-alt")}
        >
          {body}
        </a>
      ) : (
        <div className={boxClass}>{body}</div>
      )}
    </li>
  );
}
