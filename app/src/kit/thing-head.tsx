/**
 * The head of a page that has places of its own and so draws its title itself: the way back, the
 * title (the page's, or the identifier of the one thing it shows), what is so of it, and what
 * stands beside it.
 */
import type { ReactNode } from "react";
import { Icon } from "./icon.tsx";
import "./thing-head.css";

export function ThingHead(props: {
  /** Where the page is a place of: the way back to it, over the title. */
  readonly back?: { readonly text: string; readonly to: string };
  /** A line over the title: what chooses which thing the page shows. */
  readonly over?: ReactNode;
  readonly title: string;
  /** The title is an identifier: set in the type of identifiers, a step smaller. */
  readonly mono?: boolean;
  /** Right after the title: its state, its kind. */
  readonly beside?: ReactNode;
  /** What it is about, in a sentence. */
  readonly about?: string | undefined;
  /** Lines under that: what is so of it. */
  readonly children?: ReactNode;
  /** What stands at the end of the head. */
  readonly action?: ReactNode;
}) {
  const { back, over, title, mono = false, beside, about, action } = props;
  return (
    <div className="ofs-thing-head">
      {back !== undefined && (
        <a className="ofs-thing-back" href={back.to}>
          <Icon name="back" size="small" />
          {back.text}
        </a>
      )}
      {over}
      <div className="ofs-thing-top">
        <div className="ofs-thing-words">
          <div className="ofs-thing-line">
            <h1 className="ofs-thing-title" data-mono={mono || undefined}>
              {title}
            </h1>
            {beside}
          </div>
          {about !== undefined && about !== "" && (
            <p className="ofs-thing-about">{about}</p>
          )}
          {props.children}
        </div>
        {action !== undefined && (
          <div className="ofs-thing-action">{action}</div>
        )}
      </div>
    </div>
  );
}
