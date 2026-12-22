/** Boxes that group: a card, a section with a heading, and a line between two groups. */
import { type ReactNode, useId } from "react";
import "./card.css";

/** One thing among others like it. */
export const Card = (props: { readonly children: ReactNode }) => (
  <div className="kit-box">{props.children}</div>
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
  /** With less room around it, for one of many. */
  readonly compact?: boolean;
  readonly children: ReactNode;
}) {
  const { title, name, level = 2, action, compact, children } = props;
  const id = useId();
  const Heading = `h${level}` as const;
  return (
    <section
      aria-label={name}
      aria-labelledby={name === undefined ? id : undefined}
      className="kit-box kit-section"
      data-compact={compact}
    >
      <div className="kit-section-head">
        <Heading id={id} className="kit-section-title">
          {title}
        </Heading>
        {action}
      </div>
      {children}
    </section>
  );
}

export const Divider = () => <hr className="kit-divider" />;
