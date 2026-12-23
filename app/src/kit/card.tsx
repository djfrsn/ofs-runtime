/** Boxes that group: a card, a section with a heading, and a line between two groups. */
import { type ReactNode, useId } from "react";
import { addressOf, type Place } from "./place.ts";
import "./card.css";

/** One thing among others like it. As a `line` it holds a line or two and has less room over them. */
export const Card = (props: {
  readonly look?: "line";
  readonly children: ReactNode;
}) => (
  <div className="kit-box" data-look={props.look}>
    {props.children}
  </div>
);

/** A named part of a page. */
export function Section(props: {
  readonly title: string;
  /** Its name for a screen reader, on a page where another section has the same title. */
  readonly name?: string;
  /** The depth of its heading in the page: 2 under the page's title. */
  readonly level?: 2 | 3 | 4;
  /** A control for the whole section, at the end of its heading's line. */
  readonly action?: ReactNode;
  /**
   * On a page of cards: `list` over rows, `thing` for one of several things, and `group` for a
   * heading over several cards, which has no box of its own. As `rows` its head and each of its
   * rows reach from edge to edge, with a line between them; what is no row stands in a `Words`.
   */
  readonly look?: "list" | "thing" | "group" | "rows";
  /**
   * The room around what a box holds, where a board has less than a box has: `rows` for rows that
   * have room of their own at the sides, `even` for the same on every side.
   */
  readonly inset?: "rows" | "even";
  /** What stands right after the title: how many, or what is so. */
  readonly beside?: ReactNode;
  /** A quieter line under the title. */
  readonly under?: ReactNode;
  /** What stands before the name and its line: the tile of a thing. */
  readonly before?: ReactNode;
  /** Where the thing is opened: its title, and the tile before it, lead there. */
  readonly to?: Place;
  /** One quiet line under all of it; as a `sentence` it may wrap, and stands closer. */
  readonly foot?: ReactNode;
  readonly footLook?: "sentence";
  readonly children?: ReactNode;
}) {
  const { title, name, level = 2, action, look, beside, under } = props;
  const { before, foot, footLook } = props;
  const id = useId();
  const address = props.to === undefined ? undefined : addressOf(props.to);
  const Heading = `h${level}` as const;
  const named = (
    <div className="kit-section-name">
      <div className="kit-section-line">
        <Heading id={id} className="kit-section-title">
          {address === undefined ? (
            title
          ) : (
            <a className="kit-section-to" href={address}>
              {title}
            </a>
          )}
        </Heading>
        {beside}
      </div>
      {under}
    </div>
  );
  return (
    <section
      aria-label={name}
      aria-labelledby={name === undefined ? id : undefined}
      className={look === "group" ? "kit-section" : "kit-box kit-section"}
      data-look={look}
      data-inset={props.inset}
    >
      <div className="kit-section-head">
        {before === undefined ? (
          named
        ) : (
          <div className="kit-section-lead">
            {address === undefined ? (
              before
            ) : (
              // The title beside it is the link a keyboard and a screen reader meet.
              <a
                className="kit-section-to"
                href={address}
                tabIndex={-1}
                aria-hidden="true"
              >
                {before}
              </a>
            )}
            {named}
          </div>
        )}
        {action}
      </div>
      {props.children}
      {foot !== undefined && (
        <div className="kit-section-foot" data-look={footLook}>
          {foot}
        </div>
      )}
    </section>
  );
}

/** In a section of `rows`: what is no row, with the room of one. */
export const Words = (props: { readonly children: ReactNode }) => (
  <div className="kit-section-words">{props.children}</div>
);

/**
 * With `tight` there is less room around it, for two groups of a line each. `quiet` is the faint
 * line over the last line of a card.
 */
export const Divider = (props: {
  readonly tight?: boolean;
  readonly quiet?: boolean;
}) => (
  <hr
    className="kit-divider"
    data-tight={props.tight}
    data-quiet={props.quiet}
  />
);
