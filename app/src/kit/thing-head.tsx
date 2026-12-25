/**
 * The head of a page that has places of its own and so draws its title itself: the way back, the
 * title (the page's, or the identifier of the one thing it shows), what is so of it, and what
 * stands beside it.
 */
import type { ReactNode } from "react";
import { Icon } from "./icon.tsx";
import "./thing-head.css";

interface Step {
  /** What it leads to, as it is read out: `The run before: <id>`. */
  readonly label: string;
  /** Undefined where there is none: it is drawn off. */
  readonly to: string | undefined;
}

const StepLink = (props: Step & { readonly icon: "previous" | "next" }) =>
  props.to === undefined ? (
    <span className="ofs-thing-step" data-off title={props.label}>
      <Icon name={props.icon} size="small" />
      <span className="kit-spoken">{props.label}</span>
    </span>
  ) : (
    <a
      className="ofs-thing-step"
      href={props.to}
      aria-label={props.label}
      title={props.label}
    >
      <Icon name={props.icon} size="small" />
    </a>
  );

/** Beside the title of one of several: the ways to the one before it and the one after. */
export const ThingSteps = (props: {
  readonly before: Step;
  readonly after: Step;
}) => (
  <span className="ofs-thing-steps">
    <StepLink {...props.before} icon="previous" />
    <StepLink {...props.after} icon="next" />
  </span>
);

export function ThingHead(props: {
  /** Where the page is a place of: the way back to it, over the title. */
  readonly back?: { readonly text: string; readonly to: string };
  /** A line over the title: what chooses which thing the page shows. */
  readonly over?: ReactNode;
  readonly title: string;
  /** The title is an identifier: set in the type of identifiers, a step smaller. */
  readonly mono?: boolean;
  /** The identifier of what the title's words are about, in the title after them (`Label <scorer>`). */
  readonly subject?: string;
  /** Right after the title: its state, its kind. */
  readonly beside?: ReactNode;
  /** What it is about, in a sentence. */
  readonly about?: string | undefined;
  /** The sentence is one short line: set as close under the title as a line of a label. */
  readonly aboutLook?: "line";
  /** Lines under that: what is so of it. */
  readonly children?: ReactNode;
  /** What stands at the end of the head: beside the title and its lines. */
  readonly action?: ReactNode;
  /**
   * `top`: the action stands at the head's top, beside the way back or the line over the title.
   * `beside`: it stays in the title's row however long the text under the title is, which is then
   * no wider than a column of reading.
   */
  readonly actionAt?: "top" | "beside";
}) {
  const { back, over, title, mono = false, beside, about, action } = props;
  const top = props.actionAt === "top" && action !== undefined;
  const first = (
    <>
      {back !== undefined && (
        <a className="ofs-thing-back" href={back.to}>
          <Icon name="back" size="small" />
          {back.text}
        </a>
      )}
      {over !== undefined && <div className="ofs-thing-over">{over}</div>}
    </>
  );
  return (
    <div className="ofs-thing-head">
      {top ? (
        <div className="ofs-thing-first">
          {first}
          <div className="ofs-thing-action">{action}</div>
        </div>
      ) : (
        first
      )}
      <div
        className="ofs-thing-top"
        data-beside={props.actionAt === "beside" || undefined}
      >
        <div className="ofs-thing-words">
          <div className="ofs-thing-line">
            <h1 className="ofs-thing-title" data-mono={mono || undefined}>
              {title}
              {props.subject !== undefined && (
                <>
                  {" "}
                  <span className="ofs-thing-subject">{props.subject}</span>
                </>
              )}
            </h1>
            {beside}
          </div>
          {about !== undefined && about !== "" && (
            <p className="ofs-thing-about" data-look={props.aboutLook}>
              {about}
            </p>
          )}
          {props.children !== undefined && (
            <div className="ofs-thing-under">{props.children}</div>
          )}
        </div>
        {action !== undefined && !top && (
          <div className="ofs-thing-action">{action}</div>
        )}
      </div>
    </div>
  );
}
