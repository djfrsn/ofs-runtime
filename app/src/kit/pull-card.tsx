/**
 * The pull request of a delivery, as a card under the delivery's steps: its number, its title and
 * its state, the way to it on the forge and the stack it is in. What it says of itself and its
 * checks (`pull-checks.tsx`) stand under that.
 */
import type { ReactNode } from "react";
import { addressOf } from "./place.ts";
import "./pull-card.css";
import { RecordIcon } from "./record-icon.tsx";

export function PullCard(props: {
  readonly number: number;
  /** The words after the number: its title, once it was read. */
  readonly title?: string | undefined;
  /** Where it is: the repository, and the branch it takes into which. */
  readonly where: ReactNode;
  /** How it stands, or what the delivery did to it, in a word: `Open`, `Merged`, `Updated`. */
  readonly state: string;
  readonly tone: "ok" | "plain" | "merge";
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
          <h2 className="ofs-pull-name">
            <b>#{props.number}</b>{" "}
            {props.title === undefined ? (
              <span className="ofs-pull-untitled">Pull request</span>
            ) : (
              <span title={props.title}>{props.title}</span>
            )}
          </h2>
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
