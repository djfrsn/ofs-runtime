/**
 * A line that says how something on the page is to be read: on a quiet fill, with an "i" before it.
 * With `warn`, what a person should look at, named first: on the fill of a warning, with its sign.
 */
import type { ReactNode } from "react";
import "./card.css";
import { Icon, type IconName } from "./icon.tsx";
import "./notice.css";

export const Notice = (props: {
  readonly text: string;
  readonly warn?: string;
}) => (
  <p
    className="ofs-notice"
    data-tone={props.warn === undefined ? undefined : "warn"}
  >
    <Icon name={props.warn === undefined ? "info" : "warning"} />
    <span>
      {props.warn !== undefined && <strong>{props.warn} </strong>}
      {props.text}
    </span>
  </p>
);

/**
 * A card of one sentence at the foot of a page: what it is about as an icon, the sentence, and at
 * its end what can be done about it. On a narrow page the control goes under the sentence.
 */
export const FootCard = (props: {
  readonly icon: IconName;
  readonly text: string;
  readonly action: ReactNode;
}) => (
  <div className="kit-box ofs-foot-card">
    <Icon name={props.icon} />
    <p>{props.text}</p>
    {props.action}
  </div>
);
