/** A line that says how something on the page is to be read: on a quiet fill, with an "i" before it. */
import { Icon } from "./icon.tsx";
import "./notice.css";

export const Notice = (props: { readonly text: string }) => (
  <p className="ofs-notice">
    <Icon name="info" />
    <span>{props.text}</span>
  </p>
);
