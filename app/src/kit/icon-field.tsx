/**
 * The icon of one thing as a field of the panel: the icon on its tile, what it is called, and at
 * the end what can be done about it.
 */
import type { ReactNode } from "react";
import type { Hue } from "./diagram.tsx";
import type { IconName } from "./icon.tsx";
import { StageTile } from "./inspector.tsx";
import "./icon-field.css";

export const IconField = (props: {
  readonly icon: IconName;
  readonly hue: Hue;
  /** What the icon and the tint are called. */
  readonly name: string;
  /** A quiet line under the name: where the choice comes from. */
  readonly note: string;
  /** At the end: a button. */
  readonly action?: ReactNode;
}) => (
  <div className="kit-field-card kit-icon-field">
    <div className="kit-field-card-label">Icon</div>
    <div className="kit-icon-field-row">
      <StageTile icon={props.icon} hue={props.hue} small />
      <span className="kit-icon-field-words">
        <span className="kit-icon-field-name" title={props.name}>
          {props.name}
        </span>
        <span className="kit-icon-field-note" title={props.note}>
          {props.note}
        </span>
      </span>
      {props.action}
    </div>
  </div>
);
