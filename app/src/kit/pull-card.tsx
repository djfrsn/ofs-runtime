/**
 * The pull request of a delivery, as a card under the delivery's steps: its number and what is
 * known of it, the way to it on the forge, the stack it is in, and the places of what the control
 * room does not read from the forge yet: its description and its checks.
 */
import type { ReactNode } from "react";
import { addressOf } from "./place.ts";
import "./pull-card.css";
import { RecordIcon } from "./record-icon.tsx";
import { Tooltip } from "./tooltip.tsx";

export function PullCard(props: {
  readonly number: number;
  /** The words after the number: its title, where one is known. */
  readonly title?: string | undefined;
  /** Where it is: the repository, and the branch it takes into which. */
  readonly where: ReactNode;
  /** What the delivery did to it, in a word: `Opened`, `Updated`, `Draft`. */
  readonly state: string;
  readonly tone: "ok" | "plain";
  /** The address of it on the forge, and the words of the way there. */
  readonly url: string;
  readonly view: string;
  /** Under the head: the stack it is in, where it is in one. */
  readonly stack?: ReactNode;
  readonly children?: ReactNode;
}) {
  const address = addressOf({ kind: "outside", url: props.url });
  return (
    <li className="ofs-pull">
      <div className="ofs-pull-head">
        <span className="ofs-pull-tile">
          <RecordIcon name="trigger" />
        </span>
        <div className="ofs-pull-text">
          <p className="ofs-pull-name">
            <b>#{props.number}</b>
            {props.title === undefined ? (
              <Tooltip text="Not built yet">
                <span
                  className="ofs-pull-untitled"
                  tabIndex={0}
                  aria-disabled="true"
                >
                  Pull request
                  <span className="kit-spoken">: its title is not read</span>
                </span>
              </Tooltip>
            ) : (
              <span title={props.title}>{props.title}</span>
            )}
          </p>
          <p className="ofs-pull-where">{props.where}</p>
        </div>
        <span className="ofs-pull-state" data-tone={props.tone}>
          <span />
          {props.state}
        </span>
        {address !== undefined && (
          <a
            className="ofs-pull-view"
            href={address}
            target="_blank"
            rel="noopener noreferrer"
          >
            <RecordIcon name="outside" />
            {props.view}
            <span className="kit-spoken">
              : pull request {props.number} (opens in a new tab)
            </span>
          </a>
        )}
      </div>
      {props.stack}
      {props.children}
    </li>
  );
}

/** The pull request under this one in its stack. */
export const PullStack = (props: {
  readonly on: string;
  readonly text: string;
}) => (
  <p className="ofs-pull-stack">
    <span>
      <RecordIcon name="trigger" />
      Stacked on <b>{props.on}</b>
    </span>
    {props.text}
  </p>
);

/** What the card will open or list, switched off: the description, and a row for the checks. */
export const PullOff = (props: {
  readonly text: string;
  readonly about: string;
}) => (
  <Tooltip text="Not built yet">
    <button type="button" className="ofs-pull-off" aria-disabled="true">
      {props.text}
      <RecordIcon name="unfold" />
      <span className="kit-spoken">: {props.about}</span>
    </button>
  </Tooltip>
);

/** The checks of the pull request: a title, what is known of them, and a row for each. */
export const PullChecks = (props: {
  readonly title: string;
  readonly note: string;
  readonly children: ReactNode;
}) => (
  <div className="ofs-pull-checks">
    <p>
      <b>{props.title}</b>
      <span>{props.note}</span>
    </p>
    <ul>{props.children}</ul>
  </div>
);

/** A row of the checks that says they are not read yet, in the place of the rows. */
export const PullCheckOff = (props: { readonly text: string }) => (
  <li className="ofs-pull-check" data-off="true">
    <span className="ofs-pull-check-mark" />
    <Tooltip text="Not built yet">
      <span tabIndex={0} aria-disabled="true">
        {props.text}
      </span>
    </Tooltip>
  </li>
);
