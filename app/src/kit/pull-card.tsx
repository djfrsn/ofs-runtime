/**
 * The pull request of a delivery, as a card under the delivery's steps: its mark with
 * its number, its title, the way to it on the forge and the stack it is in. What it says of itself and its
 * checks (`pull-checks.tsx`) stand under that.
 */
import type { ReactNode } from "react";
import { addressOf } from "./place.ts";
import "./pull-card.css";
import { PullMark, type ShownPull } from "./pull-mark.tsx";
import { RecordIcon } from "./record-icon.tsx";

export function PullCard(props: {
  /** The mark says its number and how it stands; its title is there once it was read. */
  readonly pull: ShownPull;
  /** Where it is: the repository, and the branch it takes into which. */
  readonly where: ReactNode;
  /** The address of it on the forge, and the words of the way there. */
  readonly url: string;
  readonly view: string;
  /** Under the head: the stack it is in, where it is in one. */
  readonly stack?: ReactNode;
  readonly children?: ReactNode;
}) {
  const { title, number } = props.pull;
  const address = addressOf({ kind: "outside", url: props.url });
  return (
    <li className="ofs-pull">
      <div className="ofs-pull-head">
        <PullMark pull={props.pull} />
        <div className="ofs-pull-text">
          <h2 className="ofs-pull-name">
            {title === undefined ? (
              <span className="ofs-pull-untitled">Pull request</span>
            ) : (
              <span title={title}>{title}</span>
            )}
          </h2>
          <p className="ofs-pull-where">{props.where}</p>
        </div>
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
              : pull request {number} (opens in a new tab)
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
