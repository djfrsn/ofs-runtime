/**
 * On the canvas in place of a drawing that cannot be made: what happened, in the middle, and under
 * it cards of what is wrong. The canvas scrolls when they are longer than it.
 */
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon.tsx";
import { StatusPill } from "./pill.tsx";
import "./canvas-notice.css";

export const CanvasNotice = (props: {
  readonly icon: IconName;
  readonly title: string;
  readonly text: string;
  /** The buttons under the text. */
  readonly actions?: ReactNode;
  /** A quiet line under the buttons. */
  readonly note?: ReactNode;
  /** The cards under it. */
  readonly children?: ReactNode;
}) => (
  <div className="kit-canvas-notice">
    <div className="kit-canvas-notice-head">
      <span className="kit-canvas-notice-tile" aria-hidden="true">
        <Icon name={props.icon} />
      </span>
      <h2 className="kit-canvas-notice-title">{props.title}</h2>
      <p className="kit-canvas-notice-text">{props.text}</p>
      {props.actions !== undefined && (
        <div className="kit-canvas-notice-actions">{props.actions}</div>
      )}
      {props.note !== undefined && (
        <div className="kit-canvas-notice-note">{props.note}</div>
      )}
    </div>
    <div className="kit-canvas-notice-cards">{props.children}</div>
  </div>
);

/** A card of the notice: a name, how many it holds, and its rows. */
export const NoticeCard = (props: {
  readonly title: string;
  readonly count: number;
  readonly children: ReactNode;
}) => (
  <section className="kit-notice-card" aria-label={props.title}>
    <h3 className="kit-notice-card-head">
      {props.title}
      <span className="kit-notice-card-count">{props.count}</span>
    </h3>
    {props.children}
  </section>
);

/** Something the factory's files get wrong, as a row: how grave, where, what, and its code. */
export const NoticeFinding = (props: {
  readonly grave: boolean;
  /** The file, and the place in it. */
  readonly where: string;
  readonly message: string;
  readonly code: string;
}) => (
  <div className="kit-notice-row">
    <StatusPill
      state={props.grave ? "fail" : "warn"}
      word={props.grave ? "Error" : "Warning"}
    />
    <div className="kit-notice-words">
      {props.where !== "" && (
        <code className="kit-notice-where">{props.where}</code>
      )}
      <p className="kit-notice-message">{props.message}</p>
      <code className="kit-notice-code">{props.code}</code>
    </div>
  </div>
);

/** A row of a card that holds anything else. */
export const NoticeRows = (props: { readonly children: ReactNode }) => (
  <div className="kit-notice-rows">{props.children}</div>
);
