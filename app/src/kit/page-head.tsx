/**
 * The head of a page that draws its own: the way back, the title, what the page is about or what
 * is so of the one thing it shows, and what stands beside the title.
 */
import { Children, type ReactNode } from "react";
import { Icon } from "./icon.tsx";
import "./page-head.css";

/** A line of small facts with a point between them, and an icon before the first. */
export const FactLine = (props: {
  readonly icon?: "clock" | "branch";
  /** What stands before the facts and is no fact: a state, a kind. */
  readonly before?: ReactNode;
  /** A point between what stands before and the first fact. */
  readonly parted?: boolean;
  readonly facts: readonly ReactNode[];
}) => (
  <div className="kit-fact-line" data-parted={props.parted}>
    {props.before}
    {Children.map(
      props.facts.filter(
        (fact) => fact !== "" && fact !== false && fact != null,
      ),
      (fact, at) => (
        <span className="kit-fact">
          {at === 0 && props.icon !== undefined && (
            <Icon name={props.icon} size="small" />
          )}
          {fact}
        </span>
      ),
    )}
  </div>
);

export function PageHead(props: {
  /** Where the page is a place of: the way back to it, over the title. */
  readonly back?: { readonly text: string; readonly to: string };
  readonly title: string;
  /** What the page is about, in a sentence or two. */
  readonly about?: string;
  /** The sentence as the boards of a list have it: a step smaller, and broken sooner. */
  readonly lead?: boolean;
  /** Lines under the title: what is so of it. */
  readonly children?: ReactNode;
  /** What stands beside the title. */
  readonly action?: ReactNode;
}) {
  const { back, title, about, action } = props;
  return (
    <div className="kit-page-head">
      {back !== undefined && (
        <a className="kit-page-back" href={back.to}>
          <Icon name="back" size="small" />
          {back.text}
        </a>
      )}
      <div className="kit-page-head-top">
        <div className="kit-page-head-words">
          <h1 className="kit-page-title">{title}</h1>
          {about !== undefined && (
            <p className="kit-page-about" data-lead={props.lead}>
              {about}
            </p>
          )}
        </div>
        {action !== undefined && (
          <div className="kit-page-head-action">{action}</div>
        )}
      </div>
      {props.children}
    </div>
  );
}
